import {defineConfig} from 'vite';
export default defineConfig(async ()=>{
  if(process.env.SABAGE_CF_BUILD!=='1')return {};
  const pluginName='@cloudflare/vite-plugin';
  const {cloudflare}=await import(pluginName);
  return {plugins:[cloudflare()]};
});
