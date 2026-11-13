import { ApiStatus } from '@/components/api-status/api-status';
import { Card, CardTitle } from '@/components/ui/card';

export function HomePage() {
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Início</h1>
      <Card>
        <CardTitle>Estado do sistema</CardTitle>
        <div className="mt-2">
          <ApiStatus />
        </div>
      </Card>
    </div>
  );
}
