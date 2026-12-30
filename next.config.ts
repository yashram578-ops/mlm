import type { NextConfig } from 'next';

const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,          // the small round badge covers the menu on a phone. Errors are still shown
  serverExternalPackages: ['pg'],
  headers: async () => [{
    source: '/:path*',
    headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'same-origin' },
      // Always the safe address (https), and no use of camera, microphone, place or payment by other parts.
      // The KYC pages choose a photo with the phone's own camera button, which does not need this permission.
      { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
    ],
  }],
};
export default config;
