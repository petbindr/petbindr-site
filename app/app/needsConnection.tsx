// A screen loaded on demand (list 76 #10) that this browser hasn't kept and can't fetch (no
// signal, or kept by a worker a deploy replaced) says so in its place. Without it the failed
// import reached no error boundary and took the whole of /app down (review fl76 iii-1).
// Loading the part is tried again on the next page load (next/dynamic keeps a failed import).

export function NeedsConnection() {
  return (
    <p role="status" className="font-inter text-(--slate-gray)">
      This part of the page needs a connection. Reload it when you&rsquo;re back online.
    </p>
  );
}

/** For `import("./X").catch(notKept)`: the module's place when it couldn't load */
export const notKept = () => ({ default: NeedsConnection });
