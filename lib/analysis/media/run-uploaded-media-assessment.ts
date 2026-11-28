import "server-only";

import {
  deepfakeAssessmentSchema,
  imageReuseAssessmentSchema,
  uploadedMediaAssessmentRunSchema,
  type UploadedMediaAssessmentRun,
} from "../../contracts/media-assessment.ts";
import type { FetchedImage } from "../../server/media-fetcher.ts";
import { assessWithSightengine, searchUploadedImageWithGoogleLens } from "../../server/media-providers.ts";
import { getServerEnv } from "../../server/env.ts";

type Dependencies = {
  getEnv?: typeof getServerEnv;
  assessDeepfake?: typeof assessWithSightengine;
  searchImage?: typeof searchUploadedImageWithGoogleLens;
  now?: () => Date;
};

function unavailableDeepfake(image: FetchedImage, limitation: string) {
  return deepfakeAssessmentSchema.parse({
    version: 1,
    status: "unavailable",
    mediaIndex: 0,
    mediaKey: null,
    models: {
      deepfake: { status: "unavailable", score: null },
      aiGenerated: { status: "unavailable", score: null },
    },
    provider: null,
    modelSet: ["deepfake", "genai"],
    requestId: null,
    operations: null,
    processing: { sha256: image.sha256, mimeType: image.mimeType, byteLength: image.byteLength, width: image.width, height: image.height },
    fetchedAt: null,
    cacheHit: false,
    limitations: [limitation],
  });
}

function unavailableImageReuse(limitation: string) {
  return imageReuseAssessmentSchema.parse({
    version: 1,
    status: "unavailable",
    mediaIndex: 0,
    mediaKey: null,
    matches: [],
    searchId: null,
    provider: null,
    searches: 0,
    cacheHit: false,
    fetchedAt: null,
    coverageNote: "No reverse-image result is available for this image.",
    limitations: [limitation],
  });
}

export async function runUploadedMediaAssessment(
  image: FetchedImage,
  dependencies: Dependencies = {},
): Promise<UploadedMediaAssessmentRun> {
  const now = dependencies.now ?? (() => new Date());
  const env = (dependencies.getEnv ?? getServerEnv)();
  let deepfake = unavailableDeepfake(image, "sightengine_credentials_missing");
  let imageReuse = unavailableImageReuse("serpapi_key_missing");
  const providerUsage: UploadedMediaAssessmentRun["providerUsage"] = {
    serpapi: { requests: 0, searches: 0, cacheHit: false, errorCode: null },
    sightengine: { requests: 0, operations: null, cacheHit: false, errorCode: null },
  };

  if (env.SIGHTENGINE_API_USER && env.SIGHTENGINE_API_SECRET) {
    const result = await (dependencies.assessDeepfake ?? assessWithSightengine)({
      image,
      mediaIndex: 0,
      mediaKey: null,
      apiUser: env.SIGHTENGINE_API_USER,
      apiSecret: env.SIGHTENGINE_API_SECRET,
    }, { now });
    deepfake = result.result;
    providerUsage.sightengine.requests = 1;
    providerUsage.sightengine.operations = result.usageUnits;
    providerUsage.sightengine.errorCode = result.errorCode;
  }

  if (env.SERPAPI_API_KEY) {
    const result = await (dependencies.searchImage ?? searchUploadedImageWithGoogleLens)({
      image,
      mediaIndex: 0,
      mediaKey: null,
      apiKey: env.SERPAPI_API_KEY,
    }, { now });
    imageReuse = result.result;
    providerUsage.serpapi.requests = result.imageUploads + result.lensRequests;
    providerUsage.serpapi.searches = result.usageUnits;
    providerUsage.serpapi.errorCode = result.errorCode;
  }

  return uploadedMediaAssessmentRunSchema.parse({
    version: 1,
    source: "direct_upload",
    processing: { sha256: image.sha256, mimeType: image.mimeType, byteLength: image.byteLength, width: image.width, height: image.height },
    deepfake,
    imageReuse,
    providerUsage,
  });
}
