import { createBackendApp } from './bootstrap';

async function bootstrap() {
  const { app, port } = await createBackendApp();
  await app.listen(port);
}

bootstrap();
