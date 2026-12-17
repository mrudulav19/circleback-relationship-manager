import { Compass } from 'lucide-react';
import { ButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';

export function NotFoundPage() {
  return (
    <Card className="mt-10">
      <EmptyState icon={<Compass size={22} />} title="We couldn't find that page" action={<ButtonLink to="/">Back to dashboard</ButtonLink>}>
        It may have been removed, or the link is not quite right.
      </EmptyState>
    </Card>
  );
}
