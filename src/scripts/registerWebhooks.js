import { config } from '../config/env.js';
import { refreshShopifyAccessToken } from '../services/shopifyClient.js';

const BASE_URL = (process.argv[2] || process.env.PUBLIC_BASE_URL || 'https://expert-limegreen-chough-19.hostingersite.com').replace(/\/+$/, '');

const TARGET_WEBHOOKS = [
  { topic: 'orders/create', address: `${BASE_URL}/api/webhooks/shopify/orders-create` },
  { topic: 'orders/cancelled', address: `${BASE_URL}/api/webhooks/shopify/orders-cancel` },
  { topic: 'customers/create', address: `${BASE_URL}/api/webhooks/shopify/customers-create` },
  { topic: 'customers/update', address: `${BASE_URL}/api/webhooks/shopify/customers-update` }
];

async function run() {
  const token = await refreshShopifyAccessToken();
  const apiBase = `https://${config.shopify.shopDomain}/admin/api/${config.shopify.apiVersion}`;
  const headers = {
    'X-Shopify-Access-Token': token,
    'Content-Type': 'application/json'
  };

  const listRes = await fetch(`${apiBase}/webhooks.json`, { headers });
  const { webhooks = [] } = await listRes.json();

  for (const target of TARGET_WEBHOOKS) {
    const existing = webhooks.find(w => w.topic === target.topic);
    if (existing && existing.address === target.address) {
      console.log(`[OK] Already registered: ${target.topic} -> ${target.address} (id=${existing.id})`);
      continue;
    }

    if (existing) {
      const updRes = await fetch(`${apiBase}/webhooks/${existing.id}.json`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ webhook: { id: existing.id, address: target.address } })
      });
      const updJson = await updRes.json();
      console.log(`[UPDATED] ${target.topic} -> ${target.address}`, updRes.status, updJson.errors || `id=${updJson.webhook?.id}`);
    } else {
      const createRes = await fetch(`${apiBase}/webhooks.json`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ webhook: { topic: target.topic, address: target.address, format: 'json' } })
      });
      const createJson = await createRes.json();
      console.log(`[CREATED] ${target.topic} -> ${target.address}`, createRes.status, createJson.errors || `id=${createJson.webhook?.id}`);
    }
  }
}

run().catch(err => {
  console.error('Webhook registration failed:', err);
  process.exit(1);
});
