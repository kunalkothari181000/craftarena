import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const config = {
  port: parseInt(process.env.PORT || '3000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  syncTriggerToken: process.env.SYNC_TRIGGER_TOKEN || 'craftarena_default_token',

  optigo: {
    apiUrl: process.env.OPTIGO_API_URL || '',
    postUrl: process.env.OPTIGO_POST_URL || 'https://view.optigoapps.com/linkedapp/App/ShopifyApi',
    spNo: process.env.OPTIGO_SP_NO || '9',
    spVer: process.env.OPTIGO_SP_VER || 'Live',
    bearerToken: process.env.OPTIGO_BEARER_TOKEN || '',
    defaultCustomerId: parseInt(process.env.OPTIGO_DEFAULT_CUSTOMER_ID || '2098', 10)
  },

  shopify: {
    shopDomain: process.env.SHOPIFY_SHOP_DOMAIN || '',
    clientId: process.env.SHOPIFY_CLIENT_ID || '',
    clientSecret: process.env.SHOPIFY_CLIENT_SECRET || '',
    accessToken: process.env.SHOPIFY_ADMIN_ACCESS_TOKEN || '',
    apiVersion: process.env.SHOPIFY_API_VERSION || '2024-10',
    webhookSecret: process.env.SHOPIFY_WEBHOOK_SECRET || ''
  },

  cron: {
    priceSync: process.env.PRICE_SYNC_CRON || '0 */3 * * *',
    catalogueSync: process.env.CATALOGUE_SYNC_CRON || '0 2 * * *'
  }
};

