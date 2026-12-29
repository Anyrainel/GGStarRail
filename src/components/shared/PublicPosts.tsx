import { useEffect, useState } from "react";
import { FeedbackControls } from "@/components/shared/FeedbackControls";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useI18n } from "@/i18n/I18nContext";
import { fetchPosts, type PostPage } from "@/providers/community/client";

export function PublicPosts({
  characterId,
  revision = 0,
}: {
  characterId?: string;
  revision?: number;
}) {
  const auth = useAuth();
  return (
    <PostList
      key={`${characterId ?? "feedback"}:${revision}:${!characterId && auth.isAuthenticated ? (auth.accountId ?? "signed-in") : "anonymous"}`}
      characterId={characterId}
    />
  );
}
function PostList({ characterId }: { characterId?: string }) {
  const auth = useAuth();
  const ensureSession =
    !characterId && auth.isAuthenticated ? auth.ensureSiteSession : undefined;
  const { t, locale } = useI18n();
  const [history, setHistory] = useState<(string | null)[]>([null]);
  const [request, setRequest] = useState({
    page: 0,
    cursor: null as string | null,
  });
  const [result, setResult] = useState<PostPage | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    setFailed(false);
    fetchPosts(
      characterId,
      request.cursor,
      controller.signal,
      ensureSession
    ).then(
      (data) => {
        if (!controller.signal.aborted) setResult(data);
      },
      () => {
        if (!controller.signal.aborted) setFailed(true);
      }
    );
    return () => controller.abort();
  }, [characterId, request, ensureSession]);
  return (
    <div className="space-y-3" aria-live="polite">
      {failed ? (
        <div role="alert" className="flex items-center gap-3">
          <p>{t("community.failed")}</p>
          <Button variant="outline" onClick={() => setRequest({ ...request })}>
            {t("community.retry")}
          </Button>
        </div>
      ) : !result ? (
        <p role="status">{t("community.loading")}</p>
      ) : result.items.length === 0 ? (
        <p>{t("community.empty")}</p>
      ) : (
        result.items.map((post) => (
          <article
            key={post.id}
            className="space-y-2 break-words rounded-lg border border-border bg-gradient-card p-4"
          >
            {!characterId && <FeedbackControls post={post} />}
            <div className="flex flex-wrap items-center justify-between gap-2">
              {post.rating != null && (
                <span
                  role="img"
                  aria-label={t("feedback.stars", { count: post.rating })}
                >
                  {"★".repeat(post.rating)}
                  {"☆".repeat(5 - post.rating)}
                </span>
              )}
              <time dateTime={new Date(post.createdAt).toISOString()}>
                {new Date(post.createdAt).toLocaleString(locale)}
              </time>
            </div>
            {post.body && <p className="whitespace-pre-wrap">{post.body}</p>}
            {post.suggestion && (
              <div>
                <h2 className="font-medium">{t("feedback.suggestion")}</h2>
                <p className="whitespace-pre-wrap">{post.suggestion}</p>
              </div>
            )}
            {post.bugReport && (
              <div>
                <h2 className="font-medium">{t("feedback.bugReport")}</h2>
                <p className="whitespace-pre-wrap">{post.bugReport}</p>
              </div>
            )}
            {!characterId && post.reply && (
              <section className="mt-3 space-y-1 rounded-md border-l-2 border-primary bg-muted/50 px-3 py-2">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h2 className="text-sm font-semibold text-primary">
                    {t("feedback.teamReply")}
                  </h2>
                  <time
                    className="text-xs text-muted-foreground"
                    dateTime={new Date(post.reply.createdAt).toISOString()}
                  >
                    {new Date(post.reply.createdAt).toLocaleString(locale)}
                  </time>
                </div>
                <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">
                  {post.reply.body}
                </p>
              </section>
            )}
          </article>
        ))
      )}
      <nav
        aria-label={t("community.pagination")}
        className="flex items-center justify-between gap-3"
      >
        <Button
          variant="outline"
          disabled={!result || request.page === 0}
          onClick={() =>
            setRequest({
              page: request.page - 1,
              cursor: history[request.page - 1],
            })
          }
        >
          {t("community.previous")}
        </Button>
        <span>{request.page + 1}</span>
        <Button
          variant="outline"
          disabled={!result?.nextCursor}
          onClick={() => {
            if (!result?.nextCursor) return;
            setHistory([
              ...history.slice(0, request.page + 1),
              result.nextCursor,
            ]);
            setRequest({ page: request.page + 1, cursor: result.nextCursor });
          }}
        >
          {t("community.next")}
        </Button>
      </nav>
    </div>
  );
}
