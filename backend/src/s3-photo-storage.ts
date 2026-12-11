import {
  DeleteObjectCommand, GetBucketOwnershipControlsCommand, GetBucketVersioningCommand, GetObjectCommand,
  GetPublicAccessBlockCommand, PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';
import { Readable } from 'node:stream';
import type { PhotoStorage } from './photo-service.js';
import { UnsafePhotoBucketError } from './photo-readiness.js';

export const photoKeyPrefix = 'findback/listing-photos/';
const timeoutMs = 12_000;

function definitiveBucketFailure(reason: unknown) {
  if (!reason || typeof reason !== 'object') return false;
  const error = reason as { name?: string; $metadata?: { httpStatusCode?: number } };
  if (['RequestTimeout', 'RequestTimeoutException', 'SlowDown', 'Throttling', 'ThrottlingException'].includes(error.name ?? '')) return false;
  const status = error.$metadata?.httpStatusCode;
  return status === 301 || status === 400 || status === 401 || status === 403 || status === 404 ||
    ['NoSuchPublicAccessBlockConfiguration', 'OwnershipControlsNotFoundError', 'NoSuchBucket', 'CredentialsProviderError'].includes(error.name ?? '');
}

export function readPhotoStorageConfig(env: NodeJS.ProcessEnv) {
  const bucket = env.S3_BUCKET?.trim();
  const owner = env.S3_BUCKET_OWNER?.trim();
  const region = env.AWS_REGION?.trim();
  if (!bucket && !owner) return undefined;
  if (!bucket || !region || !owner || !/^\d{12}$/.test(owner) ||
    !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) || !/^[a-z0-9-]+$/.test(region)) {
    throw new Error('Photo storage requires S3_BUCKET, S3_BUCKET_OWNER and AWS_REGION.');
  }
  return { bucket, owner, region };
}

export function createS3PhotoStorage(config: NonNullable<ReturnType<typeof readPhotoStorageConfig>>): PhotoStorage & {
  verifyPrivateBucket(): Promise<void>;
} {
  const client = new S3Client({ region: config.region, maxAttempts: 2, ignoreConfiguredEndpointUrls: true });
  const bucket = { Bucket: config.bucket, ExpectedBucketOwner: config.owner };
  const deadline = () => ({ abortSignal: AbortSignal.timeout(timeoutMs) });
  return {
    async verifyPrivateBucket() {
      const results = await Promise.allSettled([
        client.send(new GetPublicAccessBlockCommand(bucket), deadline()),
        client.send(new GetBucketOwnershipControlsCommand(bucket), deadline()),
        client.send(new GetBucketVersioningCommand(bucket), deadline()),
      ]);
      const [access, ownership, versioning] = results;
      const block = access.status === 'fulfilled' && access.value.PublicAccessBlockConfiguration;
      if ((access.status === 'fulfilled' && (!block || !block.BlockPublicAcls || !block.IgnorePublicAcls ||
            !block.BlockPublicPolicy || !block.RestrictPublicBuckets)) ||
          (ownership.status === 'fulfilled' && ownership.value.OwnershipControls?.Rules?.[0]?.ObjectOwnership !== 'BucketOwnerEnforced') ||
          (versioning.status === 'fulfilled' && versioning.value.Status) ||
          results.some(result => result.status === 'rejected' && definitiveBucketFailure(result.reason))) {
        throw new UnsafePhotoBucketError('Unsafe photo bucket configuration.');
      }
      const failure = results.find(result => result.status === 'rejected');
      if (failure) throw failure.reason;
    },
    async put(key, body) {
      await client.send(new PutObjectCommand({
        ...bucket, Key: photoKeyPrefix + key, Body: body, ContentType: 'image/webp', ContentLength: body.length,
        ServerSideEncryption: 'AES256', IfNoneMatch: '*',
      }), deadline());
    },
    async get(key, bytes) {
      const result = await client.send(new GetObjectCommand({ ...bucket, Key: photoKeyPrefix + key }), deadline());
      if (!(result.Body instanceof Readable)) throw new Error('Invalid stored photo stream.');
      if (result.ContentLength !== bytes || result.ContentType !== 'image/webp') {
        result.Body.destroy();
        throw new Error('Invalid stored photo metadata.');
      }
      return result.Body;
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ ...bucket, Key: photoKeyPrefix + key }), deadline());
    },
  };
}
