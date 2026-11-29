import type {
  GraphicsQualityPreset,
  GraphicsSettings,
  ResolvedGraphicsQuality,
} from '../shared/types';

export interface GpuDetectionResult {
  isSoftwareGl: boolean;
  isMobileDevice: boolean;
  gpuRenderer: string;
  devicePixelRatio: number;
}

export function detectGpuProfile(): GpuDetectionResult {
  const isMobileDevice =
    typeof navigator !== 'undefined' &&
    (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
      (typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches));

  let isSoftwareGl = false;
  let gpuRenderer = 'WebGL2 Hardware';

  try {
    const probeCanvas = document.createElement('canvas');
    const gl =
      (probeCanvas.getContext('webgl2') as WebGL2RenderingContext | null) ??
      (probeCanvas.getContext('webgl') as WebGLRenderingContext | null);

    if (!gl) {
      isSoftwareGl = true;
      gpuRenderer = 'No WebGL';
    } else {
      const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
      const rawRenderer = debugExt
        ? gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL)
        : gl.getParameter(gl.RENDERER);
      gpuRenderer = String(rawRenderer || 'WebGL Renderer');
      isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpuRenderer);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    isSoftwareGl = false;
  }

  return {
    isSoftwareGl,
    isMobileDevice,
    gpuRenderer,
    devicePixelRatio: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
  };
}

export function resolveGraphicsSettings(
  preset: GraphicsQualityPreset,
  profile: GpuDetectionResult
): GraphicsSettings {
  let resolved: ResolvedGraphicsQuality;

  if (preset === 'auto') {
    if (profile.isSoftwareGl) {
      resolved = 'low';
    } else if (profile.isMobileDevice) {
      resolved = 'medium';
    } else {
      resolved = 'high';
    }
  } else {
    resolved = preset;
  }

  const dpr = Math.min(profile.devicePixelRatio, 2);

  if (resolved === 'low') {
    return {
      preset,
      resolved,
      hardwareScaling: profile.isSoftwareGl ? 1.0 : 1.25,
      shadowsEnabled: false,
      shadowMapSize: 512,
      antialias: !profile.isSoftwareGl,
      terrainSubdivisions: 72,
      treeCount: 34,
      rockCount: 22,
      isSoftwareGl: profile.isSoftwareGl,
      isMobileDevice: profile.isMobileDevice,
    };
  }

  if (resolved === 'medium') {
    return {
      preset,
      resolved,
      hardwareScaling: Math.max(1 / Math.min(dpr, 1.5), 0.75),
      shadowsEnabled: !profile.isSoftwareGl,
      shadowMapSize: 1024,
      antialias: !profile.isSoftwareGl,
      terrainSubdivisions: 96,
      treeCount: 48,
      rockCount: 30,
      isSoftwareGl: profile.isSoftwareGl,
      isMobileDevice: profile.isMobileDevice,
    };
  }

  return {
    preset,
    resolved,
    hardwareScaling: profile.isSoftwareGl ? 1.0 : 1 / dpr,
    shadowsEnabled: !profile.isSoftwareGl,
    shadowMapSize: 2048,
    antialias: !profile.isSoftwareGl,
    terrainSubdivisions: 120,
    treeCount: 64,
    rockCount: 40,
    isSoftwareGl: profile.isSoftwareGl,
    isMobileDevice: profile.isMobileDevice,
  };
}
