import { settings } from '../settings.service.js';
import { contentDisposition } from './disposition.js';

let cached = { id: null };

/** The SDK is large, so it is only loaded when S3 is in use. The client is rebuilt when settings change. */
async function connect() {
  const { endpoint, region, bucket, accessKeyId, secretAccessKey, forcePathStyle } = settings().storage;
  const id = JSON.stringify([endpoint, region, accessKeyId, secretAccessKey, forcePathStyle]);
  const sdk = await import('@aws-sdk/client-s3');
  if (cached.id !== id) {
    cached = {
      id,
      client: new sdk.S3Client({
        region,
        ...(endpoint && { endpoint }),
        forcePathStyle,
        credentials: { accessKeyId, secretAccessKey },
        maxAttempts: 2,
        requestHandler: { connectionTimeout: 5_000, requestTimeout: 30_000 },
        // Several S3-compatible stores reject the newer default checksums.
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
      }),
    };
  }
  return { sdk, bucket, client: cached.client };
}

/** AWS S3, Cloudflare R2, MinIO and other S3-compatible stores. The bucket should be private. */
export const s3Driver = {
  async put(key, buffer, { type }) {
    const { sdk, client, bucket } = await connect();
    await client.send(new sdk.PutObjectCommand({ Bucket: bucket, Key: key, Body: buffer, ContentType: type }));
  },
  async get(key) {
    const { sdk, client, bucket } = await connect();
    try {
      return (await client.send(new sdk.GetObjectCommand({ Bucket: bucket, Key: key }))).Body;
    } catch (err) {
      if (err.name === 'NoSuchKey') return null;
      throw err;
    }
  },
  async remove(key) {
    const { sdk, client, bucket } = await connect();
    await client.send(new sdk.DeleteObjectCommand({ Bucket: bucket, Key: key }));
  },
  async signedUrl(key, { seconds, name, type, inline }) {
    const { sdk, client, bucket } = await connect();
    const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
    const command = new sdk.GetObjectCommand({
      Bucket: bucket, Key: key, ResponseContentType: type, ResponseContentDisposition: contentDisposition(name, type, inline),
    });
    return getSignedUrl(client, command, { expiresIn: seconds });
  },
};
