import { createApp } from "./app";
import { D1AppointmentRepository } from "./repository";

interface Env {
  DB: D1Database;
}

const app = createApp((c) => {
  const env = c.env as Env;
  return new D1AppointmentRepository(env.DB);
});

export default app;
