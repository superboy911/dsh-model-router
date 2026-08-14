/**
 * Media channel types: isolated from the DSH text-model registry. `image_gen`
 * is the only implemented capability; video/audio/3D stay reserved.
 * @module dsh-model-router/media/types
 */
import type { MediaAdapter, MediaCapability } from '../config.ts';
export type { MediaAdapter, MediaCapability };
/** Reserved (NOT implemented) media capabilities for future v2 adapters. */
export type ReservedMediaCapability = 'video_gen' | 'audio' | 'model_3d';
/** One resolved media generation channel. */
export interface MediaChannel {
    id: string;
    name: string;
    capabilities: MediaCapability[];
    adapter: MediaAdapter;
    baseUrl: string;
    /** Credential REFERENCE (never the value). Empty = unauthenticated. */
    credential: string;
    models: string[];
    /** Explicitly allowed result hosts for image downloads (bare hostnames). */
    allowedResultHosts: string[];
    /** Default output size when the tool call omits one. */
    defaultSize?: string;
}
//# sourceMappingURL=types.d.ts.map