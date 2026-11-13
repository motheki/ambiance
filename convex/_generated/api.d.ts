/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as compact from "../compact.js";
import type * as crons from "../crons.js";
import type * as football from "../football.js";
import type * as native from "../native.js";
import type * as nflverse_compact_projection from "../nflverse/compact_projection.js";
import type * as nflverse_documents from "../nflverse/documents.js";
import type * as nflverse_model from "../nflverse/model.js";
import type * as nflverse_model_identity from "../nflverse/model_identity.js";
import type * as nflverse_model_metrics from "../nflverse/model_metrics.js";
import type * as nflverse_model_values from "../nflverse/model_values.js";
import type * as nflverse_refresh from "../nflverse/refresh.js";
import type * as nflverse_refresh_runner from "../nflverse/refresh_runner.js";
import type * as nflverse_source from "../nflverse/source.js";
import type * as nflverse_storage from "../nflverse/storage.js";
import type * as questions from "../questions.js";
import type * as read from "../read.js";
import type * as validators from "../validators.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  compact: typeof compact;
  crons: typeof crons;
  football: typeof football;
  native: typeof native;
  "nflverse/compact_projection": typeof nflverse_compact_projection;
  "nflverse/documents": typeof nflverse_documents;
  "nflverse/model": typeof nflverse_model;
  "nflverse/model_identity": typeof nflverse_model_identity;
  "nflverse/model_metrics": typeof nflverse_model_metrics;
  "nflverse/model_values": typeof nflverse_model_values;
  "nflverse/refresh": typeof nflverse_refresh;
  "nflverse/refresh_runner": typeof nflverse_refresh_runner;
  "nflverse/source": typeof nflverse_source;
  "nflverse/storage": typeof nflverse_storage;
  questions: typeof questions;
  read: typeof read;
  validators: typeof validators;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
