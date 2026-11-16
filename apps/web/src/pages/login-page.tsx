import { Button } from '@/components/ui/button';
import { Card, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function LoginPage() {
  return (
    <div className="mx-auto flex max-w-sm flex-col gap-4">
      <img src="/brand/emblem.webp" alt="Escolinha JP" width={80} height={78} className="mx-auto" />
      <h1 className="text-center text-2xl font-semibold">Entrar</h1>
      <Card>
        <CardTitle>Acesse sua conta</CardTitle>
        <form className="mt-4 flex flex-col gap-4" onSubmit={(event) => event.preventDefault()}>
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">E-mail</Label>
            <Input id="email" type="email" autoComplete="email" disabled />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="password">Senha</Label>
            <Input id="password" type="password" autoComplete="current-password" disabled />
          </div>
          <Button type="submit" disabled>
            Entrar
          </Button>
          <p className="text-sm text-muted-foreground">Login disponível em breve</p>
        </form>
      </Card>
    </div>
  );
}
