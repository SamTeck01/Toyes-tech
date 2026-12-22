import Spinner from "@/components/Spinner";

/** Says the page is coming, so a slow network doesn't look like a broken page. */
const PageLoading = () => (
  <div role="status" className="flex min-h-screen items-center justify-center gap-3 text-[#66635E]"><Spinner /> Loading</div>
);

export default PageLoading;
