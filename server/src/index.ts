import { loadConfig } from './config';
import { createApp } from './app';
import { createClaudeCaller } from './ai/claude';

const config = loadConfig();
if (!config.hasApiKey) {
  console.warn('WARNING: ANTHROPIC_API_KEY is not set. /jobs will answer 503 until it is configured (see server/.env.example).');
}
const { app, jobs } = createApp(config, createClaudeCaller(config.model));
const server = app.listen(config.port, config.host, () => {
  console.log(`Study guide server listening on http://${config.host}:${config.port} (model: ${config.model})`);
});

function shutdown() {
  jobs.close();
  server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
