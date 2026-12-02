import 'dotenv/config';
import { createServerApp } from './app';
import { getServerConfig } from './config/env';

const config = getServerConfig();
const app = createServerApp({ allowedOrigin: config.allowedOrigin });

app.listen(config.port, () => {
  console.log(
    `EduNova AI backend listening on http://localhost:${config.port}`,
  );
});
