import { defineCloudflareConfig } from '@opennextjs/cloudflare';

const config = defineCloudflareConfig({});
config.buildCommand = 'next build --webpack';
export default config;
