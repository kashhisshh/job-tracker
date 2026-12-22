import { NextResponse, type NextRequest } from 'next/server';

const PROTECTED = ['/board', '/applications', '/import'];

/**
 * Cheap gate: no session cookie means no point rendering a protected page.
 * The pages themselves still verify the session against the database, so a
 * forged cookie gets nothing.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!PROTECTED.some((path) => pathname === path || pathname.startsWith(`${path}/`))) {
    return NextResponse.next();
  }
  if (request.cookies.get('jt_session')?.value) return NextResponse.next();

  const url = request.nextUrl.clone();
  url.pathname = '/login';
  url.search = '';
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ['/board/:path*', '/applications/:path*', '/import/:path*'],
};
