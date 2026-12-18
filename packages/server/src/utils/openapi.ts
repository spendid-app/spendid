export const API_PREFIX = "/v1";

/** Path of the OpenAPI document, relative to {@link API_PREFIX}. */
export const OPENAPI_DOC_PATH = "/doc";

/** OpenAPI version of the generated document. */
export const OPENAPI_VERSION = "3.1.0";

/** Version of the API, written in the `info` section of the document. */
export const API_VERSION = "1.0.0";

/** Title of the API, written in the `info` section of the document. */
export const API_TITLE = "spendid API";

/** Categories of the operations in the document, in the order the API references list them. */
export const API_TAGS = {
  instance: { name: "Instance", description: "What the server runs and accepts, readable before signing in." },
  authentication: {
    name: "Authentication",
    description: "Signing up, in and out, passwords, e-mail verification and sessions, under /auth outside /v1.",
  },
  account: { name: "Account", description: "The profile, photo, data export and deletion of the signed-in account." },
  paymentMethods: { name: "Payment methods", description: "How to be paid back, and who read it." },
  groups: { name: "Groups", description: "Creating, reading, archiving and deleting groups." },
  members: { name: "Members and invitations", description: "Who belongs to a group and how they join it." },
  groupData: { name: "Group data", description: "Participants, categories and balances of a group." },
  synchronization: { name: "Synchronization", description: "Writing mutations and following the changes of a group." },
  receiptPhotos: { name: "Receipt photos", description: "The photos attached to an expense." },
  importExport: { name: "Import and export", description: "Taking a group out of an instance and bringing one in." },
} as const;
