import ConsoleApp from '@/components/ConsoleApp';

const VALID_PAGES = new Set(['send', 'templates', 'recipients', 'records', 'settings']);

export default async function Page({ params }: { params: Promise<{ page: string }> }) {
  const { page } = await params;
  const initialPage = VALID_PAGES.has(page) ? page : 'send';
  return <ConsoleApp initialPage={initialPage} />;
}
