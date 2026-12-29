import { FEEDBACK_ENDPOINT } from "@/providers/community/feedback";

export interface CommunityPost {
  reply?: { body: string; createdAt: number } | null;
  id: string;
  createdAt: number;
  body?: string;
  rating?: number;
  suggestion?: string | null;
  bugReport?: string | null;
  authorEmail?: string | null;
  isPublic?: boolean;
  isOwner?: boolean;
  upvotes?: number;
  hasUpvoted?: boolean;
}
export interface PostPage {
  items: CommunityPost[];
  nextCursor: string | null;
}
export class CommentError extends Error {
  constructor(readonly status: number) {
    super(`Comment failed: ${status}`);
  }
}
export function communityUrl(characterId?: string): URL {
  const url = new URL(FEEDBACK_ENDPOINT);
  if (characterId)
    url.pathname = `/api/community/v1/characters/${encodeURIComponent(characterId)}/comments`;
  url.search = "";
  url.searchParams.set("game", "HSR");
  return url;
}
export async function fetchPosts(
  characterId: string | undefined,
  cursor: string | null,
  signal: AbortSignal,
  ensureSession?: () => Promise<string>
): Promise<PostPage> {
  const url = communityUrl(characterId);
  if (cursor) url.searchParams.set("cursor", cursor);
  const headers: Record<string, string> = {};
  if (!characterId && ensureSession) {
    const expectedUser = await ensureSession();
    if (!expectedUser) throw new CommentError(401);
    headers["X-Expected-User"] = expectedUser;
  }
  const response = await fetch(url.href, {
    credentials: ensureSession && !characterId ? "same-origin" : "omit",
    redirect: "error",
    cache: "no-store",
    signal,
    ...(ensureSession && !characterId ? { headers } : {}),
  });
  if (!response.ok) throw new CommentError(response.status);
  return response.json();
}
export async function updateFeedbackPost(
  id: string,
  action: "visibility" | "vote",
  enabled: boolean,
  ensureSession: () => Promise<string>
): Promise<CommunityPost> {
  const expectedUser = await ensureSession();
  if (!expectedUser) throw new CommentError(401);
  const url = new URL(FEEDBACK_ENDPOINT);
  url.pathname += `/${encodeURIComponent(id)}/${action}`;
  const response = await fetch(url.href, {
    method: "POST",
    credentials: "same-origin",
    redirect: "error",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      "X-Expected-User": expectedUser,
    },
    body: JSON.stringify(
      action === "visibility" ? { public: enabled } : { voted: enabled }
    ),
  });
  if (!response.ok) throw new CommentError(response.status);
  return response.json();
}

export async function submitComment(
  characterId: string,
  body: string,
  ensureSession: () => Promise<string>
): Promise<void> {
  let expectedUser: string;
  try {
    expectedUser = await ensureSession();
  } catch {
    throw new CommentError(401);
  }
  if (!expectedUser) throw new CommentError(401);
  const response = await fetch(communityUrl(characterId).href, {
    method: "POST",
    credentials: "same-origin",
    redirect: "error",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      "X-Expected-User": expectedUser,
    },
    body: JSON.stringify({ body: body.trim() }),
  });
  if (!response.ok) throw new CommentError(response.status);
}
