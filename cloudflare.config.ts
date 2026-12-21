import {bindings,defineConfig,exports as workerExports} from 'cf/config';
export default defineConfig({
  accountId:'67105a5c437c2b54830d354914c1951b',
  worker:{name:'sabage',compatibilityDate:'2026-12-08',entrypoint:'./worker/index.ts',
    assets:{runWorkerFirst:['/api', '/api/*', '/', '/index', '/index.html']},
    env:{ASSETS:bindings.assets(),KGS_IDENTITY:bindings.worker({worker:'kgs01'}),ARENA:bindings.durableObject({worker:'sabage',exportName:'Arena'}),KGS_SABAGE_INTEGRATION_SECRET:bindings.secret(),ANALYTICS:bindings.d1({name:'sabage-analytics'})},
    exports:{Arena:workerExports.durableObject({storage:'sqlite'})},
  }
});
