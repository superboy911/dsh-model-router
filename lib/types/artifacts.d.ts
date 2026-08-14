/**
 * Plugin-managed artifact store. DSH core has no reusable Artifact service
 * (verified against the reference plugin), so image_gen writes its output into
 * the session workspace's `.dsh-model-router/artifacts/` directory and returns
 * a lossless descriptor the Web client renders through the plugin's preview
 * route.
 * @module dsh-model-router/artifacts
 */
/** Artifact payload family used by clients to select a safe renderer. */
export type ArtifactKind = 'image' | 'svg' | 'markdown' | 'json';
/** Intended default client action for one artifact. */
export type ArtifactPreviewIntent = 'image' | 'svg' | 'text' | 'download';
/** Stable descriptor returned by every file-producing tool of this plugin. */
export interface ArtifactDescriptor {
    path: string;
    filename: string;
    mimeType: string;
    kind: ArtifactKind;
    description: string;
    sourceTool: string;
    previewIntent: ArtifactPreviewIntent;
    bytes: number;
}
/**
 * Detect the media type from MAGIC BYTES ONLY. Content-Type is a hint that
 * must never decide truthiness; unknown content returns undefined and the
 * store refuses to persist it (MEDIA_NOT_IMAGE) — never a `.bin` file
 * labeled kind=image.
 */
export declare function sniffImageMime(bytes: Uint8Array, _contentType?: string): string | undefined;
/** File extension for a magic-confirmed media type. */
export declare function imageExtension(mimeType: string): string;
/** Writes image artifacts under one managed root directory. */
export declare class ArtifactStore {
    private readonly root;
    constructor(root: string);
    /** The managed root this store writes into. */
    get directory(): string;
    /** Persist generated image bytes and describe the committed file. */
    saveImage(bytes: Uint8Array, options: {
        description: string;
        sourceTool?: string;
        contentType?: string;
    }): Promise<ArtifactDescriptor>;
}
//# sourceMappingURL=artifacts.d.ts.map