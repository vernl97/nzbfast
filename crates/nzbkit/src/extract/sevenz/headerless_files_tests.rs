//! The `headerless_files_tests` half of `sevenz.rs`, moved to a
//! whole-file test target so the production file keeps its size-gate headroom.
//! Test bodies are unchanged.

/// 7z "number" encoding, the inverse of the reader's `ReadNumber`:
/// the first byte's top `i` bits say how many little-endian low
/// bytes follow, and its remaining low bits carry the high part.
fn num(v: u64) -> Vec<u8> {
    for i in 0..8u32 {
        if i == 7 || v < (1u64 << (7 * (i + 1))) {
            let high = (v >> (8 * i)) as u8;
            let flag = if i == 0 {
                0u8
            } else {
                ((0xFFu16 << (8 - i)) & 0xFF) as u8
            };
            let mut out = vec![flag | high];
            for b in 0..i {
                out.push((v >> (8 * b)) as u8);
            }
            return out;
        }
    }
    unreachable!("the loop returns at i == 7 at the latest")
}

/// kHeader{ kMainStreamsInfo{ kPackInfo, kUnpackInfo }, kEnd } - and
/// deliberately NO kFilesInfo.
fn header_without_files_info(pack_size: u64, unpack_size: u64) -> Vec<u8> {
    let mut h = vec![0x01u8]; // kHeader
    h.push(0x04); // kMainStreamsInfo
    h.push(0x06); // kPackInfo
    h.extend(num(0)); // packPos
    h.extend(num(1)); // numPackStreams
    h.push(0x09); // kSize
    h.extend(num(pack_size));
    h.push(0x00); // kEnd of PackInfo
    h.push(0x07); // kUnpackInfo
    h.push(0x0B); // kFolder
    h.extend(num(1)); // numFolders
    h.push(0x00); // external = 0
    h.extend(num(1)); // numCoders in this folder
    // Coder flags: idSize 1, attributes present (0x20).
    h.push(0x21);
    h.push(0x21); // coder id 0x21 = LZMA2
    h.extend(num(1)); // propsSize
    h.push(0x18); // LZMA2 dictionary prop
    h.push(0x0C); // kCodersUnpackSize
    h.extend(num(unpack_size));
    h.push(0x00); // kEnd of UnpackInfo
    h.push(0x00); // kEnd of StreamsInfo
    h.push(0x00); // kEnd of Header
    h
}

/// Wraps `header` in the 32-byte signature header, with both CRCs
/// correct so the archive is REFUSED for its content and not for
/// being malformed.
fn archive_with(header: &[u8], pack: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    out.extend_from_slice(&[b'7', b'z', 0xBC, 0xAF, 0x27, 0x1C]); // magic
    out.extend_from_slice(&[0x00, 0x04]); // version
    let start_crc_at = out.len();
    out.extend_from_slice(&[0; 4]); // startHeaderCRC, filled below
    let start_header_at = out.len();
    out.extend_from_slice(&(pack.len() as u64).to_le_bytes()); // nextHeaderOffset
    out.extend_from_slice(&(header.len() as u64).to_le_bytes()); // nextHeaderSize
    out.extend_from_slice(&crc32fast::hash(header).to_le_bytes()); // nextHeaderCRC
    let start_header = out[start_header_at..start_header_at + 20].to_vec();
    out[start_crc_at..start_crc_at + 4]
        .copy_from_slice(&crc32fast::hash(&start_header).to_le_bytes());
    out.extend_from_slice(pack);
    out.extend_from_slice(header);
    out
}

/// A Copy folder holding two sub-streams: a 0-byte `e.bin` whose
/// declared CRC is `empty_crc`, and a 3-byte `a.bin`.
fn zero_length_entry_archive(empty_crc: u32) -> Vec<u8> {
    let pack = b"abc".to_vec();
    let mut h = vec![0x01u8, 0x04]; // kHeader, kMainStreamsInfo
    h.push(0x06); // kPackInfo
    h.extend(num(0));
    h.extend(num(1));
    h.push(0x09);
    h.extend(num(3));
    h.push(0x00);
    h.push(0x07); // kUnpackInfo
    h.push(0x0B);
    h.extend(num(1));
    h.push(0x00);
    h.extend(num(1)); // one coder
    h.push(0x01); // idSize 1, no attributes
    h.push(0x00); // Copy
    h.push(0x0C);
    h.extend(num(3));
    h.push(0x00);
    h.push(0x08); // kSubStreamsInfo
    h.push(0x0D);
    h.extend(num(2));
    h.push(0x09);
    h.extend(num(0)); // first sub-stream: 0 bytes
    h.push(0x0A); // kCRC
    h.push(0x01); // all defined
    h.extend_from_slice(&empty_crc.to_le_bytes());
    h.extend_from_slice(&crc32fast::hash(b"abc").to_le_bytes());
    h.push(0x00);
    h.push(0x00); // end of StreamsInfo
    h.push(0x05); // kFilesInfo
    h.extend(num(2));
    let mut names = vec![0u8]; // external = 0
    for n in ["e.bin", "a.bin"] {
        for u in n.encode_utf16().chain([0]) {
            names.extend_from_slice(&u.to_le_bytes());
        }
    }
    h.push(0x11); // kName
    h.extend(num(names.len() as u64));
    h.extend(names);
    h.push(0x00); // end of FilesInfo
    h.push(0x00); // end of Header
    archive_with(&h, &pack)
}

/// N-UNP-30's chase half (19 Nov 2026 Neon sweep): `sevenz_run`
/// answered a 0-byte entry with an empty write and never read its
/// stream, so the verifying reader's zero-length CRC check never ran
/// and a 0-byte entry declaring a non-zero CRC one-passed - where
/// the disk arm, whose io::copy reads, refuses it.
/// NEGATIVE CONTROL, run: without the drain the bad set one-passes.
#[test]
fn a_zero_length_entry_with_a_wrong_crc_does_not_one_pass() {
    use crate::extract::Extractor;
    use crate::extract::testutil::*;
    use std::sync::Arc;
    // The fixture itself: the library refuses it once the stream is read.
    let bad = zero_length_entry_archive(0xDEAD_BEEF);
    let mut reader = sevenz_rust2::ArchiveReader::new(
        std::io::Cursor::new(bad.clone()),
        sevenz_rust2::Password::empty(),
    )
    .unwrap();
    let read = reader.for_each_entries(|_e, r| {
        std::io::copy(r, &mut std::io::sink())?;
        Ok(true)
    });
    assert!(
        read.is_err(),
        "fixture: the library must refuse the bad CRC"
    );
    for (label, arch, ok) in [
        ("good", zero_length_entry_archive(0), true),
        ("bad", bad, false),
    ] {
        let dir = tmpdir(&format!("nunp30-zero-len-{label}"));
        let ex = Arc::new(Extractor::new(&dir, 1, true));
        ex.anchor();
        ex.write(0, "release.7z", arch.len() as u64, 0, &arch)
            .unwrap();
        let rep = finish_within(&ex, 60).unwrap();
        assert_eq!(rep.fallbacks.is_empty(), ok, "{label}: {:?}", rep.fallbacks);
        if ok {
            assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), b"abc");
            assert_eq!(std::fs::read(dir.join("e.bin")).unwrap(), b"");
        } else {
            assert!(
                !rep.extracted.iter().any(|(n, _)| n == "e.bin"),
                "{label}: {:?}",
                rep.extracted
            );
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }
}

#[test]
fn a_header_with_blocks_and_no_files_info_is_refused_not_panicked_on() {
    let pack = vec![0u8; 64];
    let arch = archive_with(&header_without_files_info(64, 4096), &pack);

    let mut reader = sevenz_rust2::ArchiveReader::new(
        std::io::Cursor::new(arch),
        sevenz_rust2::Password::empty(),
    )
    .expect("the header is well formed - it is the CONTENT that is impossible");
    // Whatever the verdict, it must BE a verdict. Before the fix
    // this line did not return at all: it panicked inside the
    // vendored reader, on a thread the chase spawns without
    // catch_unwind, so the process took the hit rather than the
    // archive being refused.
    //
    // Either answer is acceptable and both are reached: with no
    // kSubStreamsInfo the block declares no sub-streams, so the
    // decode simply yields nothing; a variant that declares some is
    // refused by the files-range guard. What must never happen is a
    // panic, and no entry may be produced out of an archive that
    // names none.
    let mut seen = 0usize;
    let outcome = reader.for_each_entries(|_e, _r| {
        seen += 1;
        Ok(true)
    });
    assert_eq!(
        seen, 0,
        "an archive whose header declares no files cannot yield one"
    );
    if let Err(e) = outcome {
        let msg = e.to_string();
        assert!(
            msg.contains("stream map") || msg.contains("sub-streams") || msg.contains("pack"),
            "an unexpected refusal reason: {msg}"
        );
    }
}
