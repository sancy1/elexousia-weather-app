import { act, fireEvent, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useChatScroll } from "./useChatScroll";

function createScrollableContainer() {
  const container = document.createElement("div");
  const scrollTo = vi.fn(({ top }: ScrollToOptions) => {
    container.scrollTop = top ?? 0;
  });
  const scrollIntoView = vi.fn();
  Object.defineProperties(container, {
    clientHeight: { configurable: true, value: 200 },
    scrollHeight: { configurable: true, value: 500 },
    scrollTo: { configurable: true, value: scrollTo },
    scrollIntoView: { configurable: true, value: scrollIntoView },
  });
  return { container, scrollIntoView, scrollTo };
}

describe("useChatScroll", () => {
  it("follows new content until the user scrolls up, then exposes jump-to-latest", () => {
    const { container, scrollIntoView, scrollTo } = createScrollableContainer();
    const { result, rerender } = renderHook(
      ({ count, text, streaming }) => useChatScroll(count, text, streaming),
      { initialProps: { count: 1, text: "Question", streaming: false } },
    );

    act(() => {
      result.current.containerRef.current = container;
      container.addEventListener("scroll", result.current.handleScroll);
      result.current.scrollToLatest("smooth");
    });
    rerender({ count: 2, text: "Answer", streaming: true });
    expect(container.scrollTop).toBe(500);
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "end" });

    act(() => {
      container.scrollTop = 0;
      fireEvent.scroll(container);
    });
    expect(result.current.showJumpToLatest).toBe(true);

    rerender({ count: 2, text: "Answer continues", streaming: true });
    expect(container.scrollTop).toBe(0);

    act(() => result.current.scrollToLatest("smooth"));
    expect(container.scrollTo).toHaveBeenCalledWith({
      top: 500,
      behavior: "smooth",
    });
    expect(result.current.showJumpToLatest).toBe(false);
  });

  it("pauses following when the main content scrolls upward", () => {
    const pageContent = document.createElement("div");
    const { container, scrollIntoView } = createScrollableContainer();
    const { result, rerender } = renderHook(
      ({ count, text, streaming }) => useChatScroll(count, text, streaming),
      { initialProps: { count: 1, text: "Question", streaming: true } },
    );

    act(() => {
      result.current.contentRef.current = pageContent;
      result.current.containerRef.current = container;
      pageContent.scrollTop = 120;
      result.current.handleContentScroll({ currentTarget: pageContent });
      pageContent.scrollTop = 40;
      result.current.handleContentScroll({ currentTarget: pageContent });
    });

    rerender({ count: 1, text: "Response continues", streaming: true });

    expect(container.scrollTop).toBe(0);
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(result.current.showJumpToLatest).toBe(true);
  });
});
