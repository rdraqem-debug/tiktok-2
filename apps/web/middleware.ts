import { NextResponse, type NextRequest } from 'next/server';

/** Anyone without a session cookie goes to the sign-in page. */
export function middleware(request: NextRequest) {
  // Machine endpoints of the CRM connector (/crm/drain, /crm/lead, /crm/events)
  // carry their own token and are called by cron and by the API, never by a
  // browser session. They check the token themselves; see app/crm/*/route.ts.
  if (request.nextUrl.pathname.startsWith('/crm/')) return NextResponse.next();

  // Public legal pages: TikTok's developer review fetches these with no session.
  if (request.nextUrl.pathname === '/terms' || request.nextUrl.pathname === '/privacy') return NextResponse.next();

  // The public landing page and the form endpoint it posts to: no session by
  // design. The six protections live in the API, not in a cookie.
  if (request.nextUrl.pathname.startsWith('/p/') || request.nextUrl.pathname.startsWith('/f/') || request.nextUrl.pathname.startsWith('/confirm/')) {
    return NextResponse.next();
  }

  const hasSession = request.cookies.get('raqeem_session');
  if (!hasSession && request.nextUrl.pathname !== '/login') {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|login|track/).*)'],
};
