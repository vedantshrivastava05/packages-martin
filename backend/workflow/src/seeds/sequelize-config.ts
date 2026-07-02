/* eslint-disable no-console */
import type { SequelizeOptions } from 'sequelize-typescript';
import * as dotenv from 'dotenv';

dotenv.config();

const ssl = ['true', '1', 'yes'].includes(
  (process.env.DB_SSL ?? '').toLowerCase(),
);

/**
 * Shared Sequelize connection options for all seed scripts.
 *
 * Each seed spreads this and supplies its own `models` array:
 *   new Sequelize({ ...sequelizeConfig, models: [Foo, Bar] });
 *
 * Reads DB_* from backend/workflow/.env (loaded above). Falls back to the
 * native local Postgres (mreai @ 5434) used for local development.
 */
export const sequelizeConfig: SequelizeOptions = {
  dialect: 'postgres',
  host: process.env.DB_HOST ?? 'localhost',
  port: parseInt(process.env.DB_PORT ?? '5434', 10),
  username: process.env.DB_USERNAME ?? 'postgres',
  password: process.env.DB_PASSWORD ?? 'postgres',
  database: process.env.DB_NAME ?? 'mreai',
  logging: false,
  ...(ssl && {
    dialectOptions: { ssl: { require: true, rejectUnauthorized: false } },
  }),
};
