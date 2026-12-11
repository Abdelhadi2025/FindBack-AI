import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import {
  DeleteObjectCommand, GetBucketOwnershipControlsCommand, GetBucketVersioningCommand, GetObjectCommand,
  GetPublicAccessBlockCommand, PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';
import { createS3PhotoStorage, photoKeyPrefix, readPhotoStorageConfig } from './s3-photo-storage.js';
import { UnsafePhotoBucketError } from './photo-readiness.js';

test('requires a private owner-enforced unversioned bucket and restricts object operations to the photo prefix', async context => {
  assert.equal(readPhotoStorageConfig({}), undefined);
  assert.throws(() => readPhotoStorageConfig({ S3_BUCKET: 'findback-example' }), /requires/);
  const config = readPhotoStorageConfig({
    S3_BUCKET: 'findback-example', S3_BUCKET_OWNER: '123456789012', AWS_REGION: 'eu-west-3',
  });
  assert(config);
  let publicBlock = true;
  let versioned = false;
  let versioningFailure: Error | undefined;
  const body = Buffer.from('synthetic image');
  const objectCommands: (PutObjectCommand | GetObjectCommand | DeleteObjectCommand)[] = [];
  context.mock.method(S3Client.prototype, 'send', async (command: unknown, options: { abortSignal?: AbortSignal }) => {
    assert(options.abortSignal instanceof AbortSignal);
    if (command instanceof GetPublicAccessBlockCommand) return { PublicAccessBlockConfiguration: {
      BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: true, RestrictPublicBuckets: publicBlock,
    } };
    if (command instanceof GetBucketOwnershipControlsCommand) return {
      OwnershipControls: { Rules: [{ ObjectOwnership: 'BucketOwnerEnforced' }] },
    };
    if (command instanceof GetBucketVersioningCommand) {
      if (versioningFailure) throw versioningFailure;
      return { Status: versioned ? 'Enabled' : undefined };
    }
    if (command instanceof GetObjectCommand || command instanceof PutObjectCommand || command instanceof DeleteObjectCommand) {
      objectCommands.push(command);
      return command instanceof GetObjectCommand ? {
        Body: Readable.from([body]), ContentType: 'image/webp', ContentLength: body.length,
      } : {};
    }
    throw new Error('Unexpected S3 command.');
  });
  const storage = createS3PhotoStorage(config);
  await storage.verifyPrivateBucket();
  versioningFailure = Object.assign(new Error('timeout'), { name: 'RequestTimeout', $metadata: { httpStatusCode: 400 } });
  await assert.rejects(storage.verifyPrivateBucket(), error => error === versioningFailure);
  publicBlock = false;
  await assert.rejects(storage.verifyPrivateBucket(), UnsafePhotoBucketError);
  publicBlock = true;
  versioningFailure = Object.assign(new Error('denied'), { name: 'AccessDenied', $metadata: { httpStatusCode: 403 } });
  await assert.rejects(storage.verifyPrivateBucket(), UnsafePhotoBucketError);
  versioningFailure = undefined;
  versioned = true;
  await assert.rejects(storage.verifyPrivateBucket(), UnsafePhotoBucketError);
  await storage.put('synthetic.webp', body);
  await storage.get('synthetic.webp', body.length);
  await storage.remove('synthetic.webp');
  for (const command of objectCommands) {
    assert.equal(command.input.Key, photoKeyPrefix + 'synthetic.webp');
    assert.equal(command.input.ExpectedBucketOwner, config.owner);
  }
  const put = objectCommands[0];
  assert(put instanceof PutObjectCommand);
  assert.equal(put.input.ACL, undefined);
  assert.equal(put.input.ServerSideEncryption, 'AES256');
  assert.equal(put.input.IfNoneMatch, '*');
});
