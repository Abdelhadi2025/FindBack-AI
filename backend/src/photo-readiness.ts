export class UnsafePhotoBucketError extends Error {}

const uploadValidityMs = 5 * 60_000;

export function createPhotoReadiness(verify: () => Promise<void>, now = Date.now) {
  let verifiedAt: number | undefined;
  return {
    // Reads still go through Express authorization and a signed S3 request after a transient check failure.
    canRead: () => verifiedAt !== undefined,
    canUpload: () => verifiedAt !== undefined && now() - verifiedAt < uploadValidityMs,
    async refresh() {
      try {
        await verify();
        verifiedAt = now();
        return 'ready';
      } catch (error) {
        if (error instanceof UnsafePhotoBucketError) {
          verifiedAt = undefined;
          return 'unsafe';
        }
        return 'transient';
      }
    },
  };
}
