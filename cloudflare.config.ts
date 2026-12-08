import { defineConfig } from 'cf/config';

// Static assets only: battles run locally against explicitly labelled BOTs.
export default defineConfig({
  accountId: '67105a5c437c2b54830d354914c1951b',
  worker: {
    name: 'sabage',
    compatibilityDate: '2026-12-08',
  },
});
