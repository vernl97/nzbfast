// ONE sign-out control for every page nzbfast serves behind the login gate:
// the dashboard and the wall.
//
// The endpoint (`/logout`), the method (`POST`), and the post-signout landing
// (`/`) are daemon decisions (`route_logout`) that both shell pages mirror from
// this single shared module.

export async function signOut() {
  try { await fetch('/logout', { method: 'POST' }); } catch (_) {}
  location.href = '/';
  return false;
}

export function revealSignoutPill(on) {
  const so = document.getElementById('navSignout');
  if (so) {
    so.classList.toggle('u-hide', !on);
    so.style.display = on ? '' : 'none';
  }
}
