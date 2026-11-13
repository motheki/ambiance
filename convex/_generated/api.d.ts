/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type { ApiFromModules, FilterApi, FunctionReference } from "convex/server";
import type * as crons from "../crons.js";
import type * as football from "../football.js";
import type * as native from "../native.js";
import type * as nflverse_documents from "../nflverse/documents.js";
import type * as nflverse_model_identity from "../nflverse/model-identity.js";
import type * as nflverse_model_metrics from "../nflverse/model-metrics.js";
import type * as nflverse_model_values from "../nflverse/model-values.js";
import type * as nflverse_model from "../nflverse/model.js";
import type * as nflverse_refresh_runner from "../nflverse/refresh-runner.js";
import type * as nflverse_refresh from "../nflverse/refresh.js";
import type * as nflverse_storage from "../nflverse/storage.js";
import type * as questions from "../questions.js";
import type * as read from "../read.js";
import type * as validators from "../validators.js";

/**
 * A utility for referencing Convex functions in your app's API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
declare const fullApi: ApiFromModules<{
  crons: typeof crons;
  football: typeof football;
  native: typeof native;
  "nflverse/documents": typeof nflverse_documents;
  "nflverse/model-identity": typeof nflverse_model_identity;
  "nflverse/model-metrics": typeof nflverse_model_metrics;
  "nflverse/model-values": typeof nflverse_model_values;
  "nflverse/model": typeof nflverse_model;
  "nflverse/refresh-runner": typeof nflverse_refresh_runner;
  "nflverse/refresh": typeof nflverse_refresh;
  "nflverse/storage": typeof nflverse_storage;
  questions: typeof questions;
  read: typeof read;
  validators: typeof validators;
}>;
export declare const api: FilterApi<typeof fullApi, FunctionReference<any, "public">>;
export declare const internal: FilterApi<typeof fullApi, FunctionReference<any, "internal">>;
