// Aviso de versión nueva: compara este APK con el publicado en GitHub (release "apk-latest"). Funciones puras.
import { BUILD_INFO } from './build-info';

export const RELEASE_API = 'https://api.github.com/repos/ivanBZ97/SistemaInventarioV6/releases/tags/apk-latest';
const APK_NAME = 'riego-inteligente.apk';
export const APK_URL = `https://github.com/ivanBZ97/SistemaInventarioV6/releases/download/apk-latest/${APK_NAME}`;

export interface ReleaseInfo {
  sha: string;
  /** Número de build de GitHub Actions ("build 23" en el título o las notas), si viene. */
  run: number | null;
  publishedAt: string | null;
  /** Huella (sha256) del APK publicado, para comprobar lo que se baja; falta si GitHub no la informa. */
  sha256?: string;
}

/** El nombre de la versión que muestra Android (versionName en build.gradle). */
export const versionName = (run: number | null | undefined) => (run ? `Versión 1.0.${run}` : 'Versión de desarrollo');

/** Lee el commit (target_commitish) y el número de build del release. */
export function parseRelease(json: unknown): ReleaseInfo | null {
  if (!json || typeof json !== 'object') return null;
  const r = json as { target_commitish?: unknown; body?: unknown; name?: unknown; published_at?: unknown; assets?: unknown };
  const text = `${typeof r.name === 'string' ? r.name : ''} ${typeof r.body === 'string' ? r.body : ''}`;
  const sha = /\b([0-9a-f]{40})\b/i.exec(text)?.[1] ?? (typeof r.target_commitish === 'string' ? r.target_commitish : '');
  if (!sha) return null;
  const run = /build\s*#?\s*(\d+)/i.exec(text);
  const apk = (Array.isArray(r.assets) ? (r.assets as { name?: unknown; digest?: unknown }[]) : []).find((a) => a.name === APK_NAME);
  const sha256 = typeof apk?.digest === 'string' ? /^sha256:([0-9a-f]{64})$/i.exec(apk.digest)?.[1] : undefined;
  return {
    sha,
    run: run ? Number(run[1]) : null,
    publishedAt: typeof r.published_at === 'string' ? r.published_at : null,
    ...(sha256 ? { sha256 } : {}),
  };
}

/**
 * ¿El APK publicado es más nuevo que este? En desarrollo (build 0) nunca se avisa. Un release sin número de build
 * es del formato anterior, o sea más viejo que cualquier APK que ya trae su número.
 */
export function updateAvailable(release: ReleaseInfo | null, build: { sha: string; run: number } = BUILD_INFO): boolean {
  if (!release || build.run === 0 || release.sha === build.sha || release.run === null) return false;
  return release.run > build.run;
}
