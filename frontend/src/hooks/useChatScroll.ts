import { useCallback, useLayoutEffect, useRef, useState } from "react";

type ContentScrollEvent = { currentTarget: HTMLDivElement };

export function useChatScroll(
  messageCount: number,
  latestMessageText: string,
  isStreaming: boolean,
) {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const shouldFollowLatestRef = useRef(false);
  const previousContentScrollTopRef = useRef<number | null>(null);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);

  const scrollToLatest = useCallback((behavior: ScrollBehavior = "smooth") => {
    const container = containerRef.current;
    if (!container) return;

    shouldFollowLatestRef.current = true;
    setShowJumpToLatest(false);
    container.scrollIntoView({ behavior, block: "end" });
    container.scrollTo({ top: container.scrollHeight, behavior });
  }, []);

  const handleScroll = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;

    const isAtLatest =
      container.scrollHeight - container.scrollTop - container.clientHeight <=
      48;
    shouldFollowLatestRef.current = isAtLatest;
    setShowJumpToLatest(!isAtLatest);
  }, []);

  const handleContentScroll = useCallback((event: ContentScrollEvent) => {
    const scrollTop = event.currentTarget.scrollTop;
    const previousScrollTop = previousContentScrollTopRef.current;
    previousContentScrollTopRef.current = scrollTop;

    if (previousScrollTop !== null && scrollTop < previousScrollTop) {
      shouldFollowLatestRef.current = false;
      setShowJumpToLatest(true);
    }
  }, []);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (container && shouldFollowLatestRef.current) {
      container.scrollTop = container.scrollHeight;
      container.scrollIntoView({ behavior: "auto", block: "end" });
    }
  }, [messageCount, latestMessageText, isStreaming]);

  return {
    contentRef,
    containerRef,
    handleScroll,
    handleContentScroll,
    scrollToLatest,
    showJumpToLatest,
  };
}
