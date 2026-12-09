//! The X-DNZB-Failure report is a GET the daemon makes from inside the
//! user's network, and the link is a header from whatever answered the
//! NZB fetch. Host + scheme checks are not enough: the host is a NAME,
//! and a hostile indexer can answer that name publicly during the fetch
//! and privately at report time. The report is bound to the addresses
//! the fetch actually reached, exactly like an enclosure link.

use super::*;
use crate::testutil::{jv, with_daemon};

fn failure_job(link: &str, addrs: &[&str]) -> Arc<Mutex<Job>> {
    jv(
        "failure-origin",
        "Show.S01E01.1080p",
        json!({
            "state": "Failed",
            // `post_unavailable()`: a missing-article failure is news the
            // indexer can act on, so it reaches the fetch under test.
            "fail_code": "missing",
            "failure_link": link,
            "failure_host": "127.0.0.1",
            "failure_https": false,
            "failure_addrs": addrs,
        }),
    )
}

fn serve_one(listener: &std::net::TcpListener) {
    use std::io::{Read, Write};
    let (mut sock, _) = listener.accept().expect("the report was not sent");
    let mut buf = [0u8; 4096];
    let _ = sock.read(&mut buf);
    let _ = sock.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
}

#[test]
fn a_failure_report_is_bound_to_the_address_the_nzb_was_fetched_from() {
    let indexer = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
    let addr = indexer.local_addr().expect("addr");
    let link = format!("http://{addr}/fail?id=abc");

    with_daemon("failure-link-origin", |d| {
        *d.automation.failure_link.lock_ok() = "report".into();

        // The supported shape: the NZB was fetched from loopback, so the
        // report may go back there.
        let job = failure_job(&link, &["127.0.0.1"]);
        let server = indexer.try_clone().expect("clone listener");
        let t = std::thread::spawn(move || serve_one(&server));
        d.report_failure(&job);
        t.join().expect("server thread");

        // The rebinding case: the same NAME, witnessed at a public
        // address during the fetch and resolving to loopback now. The
        // refusal happens before any connection, so nothing is accepted.
        let moved = failure_job(&link, &["203.0.113.7"]);
        d.report_failure(&moved);
        indexer.set_nonblocking(true).expect("nonblocking");
        match indexer.accept() {
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {}
            Ok(_) => panic!("a rebind was allowed to send the failure report"),
            Err(e) => panic!("accept failed: {e}"),
        }
    });
}

/// A record written before the witness was persisted has no addresses.
/// That is not "the whole network is the source": public destinations
/// keep working, private ones are refused - the same fail-closed shape
/// `SourceOrigin::unwitnessed` documents. Exercised at the resolver, so
/// no socket is opened.
#[test]
fn a_failure_link_with_no_witness_refuses_private_destinations() {
    use nzbfast_core::netfetch::{OriginBoundResolver, SourceOrigin, resolve_netloc};
    let origin = SourceOrigin::witnessed("http://127.0.0.1:9696/fail", Vec::new());
    let bound = OriginBoundResolver::new(&origin);
    assert!(resolve_netloc(&bound, "127.0.0.1:9696").is_err());
    assert!(resolve_netloc(&bound, "8.8.8.8:443").is_ok());
}
