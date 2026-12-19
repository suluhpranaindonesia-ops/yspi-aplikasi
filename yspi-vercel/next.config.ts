import type {NextConfig} from 'next';
const nextConfig:NextConfig={
 poweredByHeader:false,
 async headers(){return [
  {source:'/:path*',headers:[
   {key:'X-Frame-Options',value:'DENY'},
   {key:'X-Content-Type-Options',value:'nosniff'},
   {key:'Referrer-Policy',value:'strict-origin-when-cross-origin'},
   {key:'Permissions-Policy',value:'camera=(), microphone=(), geolocation=(), payment=(), usb=()'},
   {key:'Content-Security-Policy',value:"frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'"},
   {key:'X-Robots-Tag',value:'noindex, nofollow'},
  ]},
  // Halaman tautan pribadi /t/[token]: tanpa login dan memuat kartu renungan orang itu.
  // Referrer-Policy diperketat ke no-referrer supaya token di URL tidak bocor ke situs lain.
  // Header keamanan lain (X-Frame-Options, CSP, noindex) tetap berlaku dari aturan di atas.
  {source:'/t/:path*',headers:[
   {key:'Referrer-Policy',value:'no-referrer'},
  ]},
 ]},
};
export default nextConfig;
