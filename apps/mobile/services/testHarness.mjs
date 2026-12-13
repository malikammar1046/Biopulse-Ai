import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

export function readSource(relative) { return fs.readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8'); }
export function compileSource(source, imports = {}, globals = {}) {
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React } }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: name => {
    if (!(name in imports)) throw new Error(`Unmocked import: ${name}`);
    return imports[name];
  }, console, URL, URLSearchParams, AbortController, setTimeout, clearTimeout, ...globals });
  return exports;
}
export function compileFile(relative, imports, globals) { return compileSource(readSource(relative), imports, globals); }

// Small hook host for executing real component handlers. This is deliberately
// separate from native layout/device acceptance tests.
export function hookHost() {
  const slots = [], cleanups = [];
  let cursor = 0, pending = [];
  const changed = (a, b) => !a || !b || a.length !== b.length || a.some((v, i) => v !== b[i]);
  const React = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children: children.flat(Infinity) } }),
    createContext: () => ({ Provider: 'Provider' }),
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }]; },
    useRef(value) { const i = cursor++; if (!(i in slots)) slots[i] = { current: value }; return slots[i]; },
    useMemo(fn, deps) { const i = cursor++; if (!slots[i] || changed(slots[i].deps, deps)) slots[i] = { deps, value: fn() }; return slots[i].value; },
    useCallback(fn, deps) { return React.useMemo(() => fn, deps); },
    useEffect(fn, deps) { const i = cursor++; if (!slots[i] || changed(slots[i].deps, deps)) { slots[i] = { deps }; pending.push(() => { cleanups[i]?.(); cleanups[i] = fn(); }); } },
  };
  return { React: { ...React, default: React },
    render(Component, props = {}) { cursor = 0; return Component(props); },
    effects() { const todo = pending; pending = []; todo.forEach(fn => fn()); },
    unmount() { cleanups.forEach(fn => fn?.()); },
  };
}
export function nodes(tree, predicate) {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(node => nodes(node, predicate));
  return [...(predicate(tree) ? [tree] : []), ...nodes(tree.props?.children, predicate)];
}
export const nativeHost = {
  View: 'View', Text: 'Text', ScrollView: 'ScrollView', Pressable: 'Pressable', TextInput: 'TextInput',
  ActivityIndicator: 'ActivityIndicator', Modal: 'Modal', Platform: { OS: 'web' },
  StyleSheet: { create: value => value, hairlineWidth: 1 },
  useWindowDimensions: () => ({ width: 390, height: 844 }),
  Alert: { alert() {} }, Share: { share: async () => {} },
};
export async function settle() { for (let i = 0; i < 12; i++) await Promise.resolve(); }

export function storeHarness(overrides = {}) {
  const host = hookHost();
  const state = { user: { id: 'alice', accessToken: 'jwt-alice', pathway: 'female_pcos' }, isAuthenticated: true };
  const calls = [];
  const api = new Proxy({}, { get: (_target, key) => {
    if (key in overrides) return overrides[key];
    if (key === 'calculateAuthoritativeBmi') return () => 0;
    if (key === 'getBmiCategory') return () => 'Not provided';
    if (key === 'resolveUserProfilePathway') return () => 'female_pcos';
    if (key === 'resolveAssessmentPathway') return p => p === 'female' || p === 'female_pcos' ? 'female_pcos' : p === 'male' || p === 'male_hypogonadism' ? 'male_hypogonadism' : null;
    return new Proxy(() => null, { get: (_t, method) => async (...args) => { calls.push([String(key), method, args]); return { data: null, error: 'Offline' }; } });
  } });
  const userServices = new Proxy({}, { get: (_t, name) => overrides[name] ?? (async () => null) });
  const { createMutationQueue } = compileFile('utils/mutationQueue.ts');
  const mod = compileFile('store/healthStore.tsx', {
    react: host.React, 'react-native': nativeHost,
    '../features/authentication': { useAuth: () => state }, '../services/userService': userServices,
    '../services': api, '../utils/mutationQueue': { createMutationQueue },
  });
  return { ...host, state, calls, mod, value: () => host.render(mod.RealtimeHealthStoreProvider).props.value };
}

export function ocrHarness() {
  const host = hookHost();
  const { ReportService, ...report } = compileFile('services/reportService.ts', { './api': {} });
  const imports = {
    react: host.React, 'react-native': nativeHost,
    'expo-router': { useRouter: () => ({ back() {}, push() {} }) },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    'expo-status-bar': { StatusBar: 'StatusBar' }, '@expo/vector-icons': { Ionicons: 'Icon' },
    '../../constants/Colors': { BioPulseColors: {} },
    '../../components/common/BioPulseBackground': { BioPulseBackground: 'Background' },
    '../../components/common/BioPulseButton': { BioPulseButton: 'Button' },
    '../../features/authentication': { useAuth: () => ({ pathway: 'female_pcos' }) },
    '../../store': { useHealthStore: () => ({ pendingOcrReport: { results: [{ id: 'lab1', testName: 'FSH', value: '6', unit: 'mIU/mL', referenceRange: '2 - 10', category: 'Hormones' }] }, confirmVerifiedLabs() {}, refreshAssessment() {} }) },
    '../../services/reportService': report,
    '../../services/ocrService': { categorizeTestName: () => 'Hormones' },
    '../../services/assessmentService': {}, '../../services/labWorkflowService': {},
  };
  const mod = compileFile('app/(app)/ocr-verify.tsx', imports);
  return { ...host, Screen: mod.default };
}
