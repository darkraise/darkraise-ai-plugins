import { nativeSchema, nativeLocations, activeNativeRun, resolveNative, configMain, runConfigCli } from './native-config.mjs';

export const schema = nativeSchema('codex');
export const locations = (cwd = process.cwd(), env = process.env) => nativeLocations('codex', cwd, env);
export const activeCodexRun = (cwd = process.cwd(), env = process.env) => activeNativeRun('codex', cwd, env);
export const resolveCodex = (cwd = process.cwd(), env = process.env) => resolveNative('codex', cwd, env);
export const main = argv => configMain('codex', argv);

runConfigCli('codex', import.meta.url);
