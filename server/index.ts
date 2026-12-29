import path from 'node:path';
import { buildApp } from './app';
import { loadConfig } from './config';
import { Store } from './db';
import { createDnsClient } from './verify/dns';
import { Engine } from './verify/engine';

try {
  const cfg = loadConfig();
  const store = new Store(path.join(cfg.dataDir, 'inboxiq.db'));
  const app = await buildApp(cfg, store, new Engine(createDnsClient(cfg.dnsServers)));
  await app.listen({ host: cfg.host, port: cfg.port });
  console.log(`InboxIQ is running at http://${cfg.host}:${cfg.port}`);
  for (const sig of ['SIGINT', 'SIGTERM'] as const) {
    process.once(sig, async () => {
      setTimeout(() => process.exit(0), 5000).unref();
      await app.close();
      store.close();
      process.exit(0);
    });
  }
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
