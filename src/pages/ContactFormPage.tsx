import { useNavigate, useParams } from 'react-router-dom';
import { useAppData } from '@/hooks/useAppData';
import { ContactForm } from '@/components/contacts/ContactForm';
import { PageHeader } from '@/components/ui/PageHeader';
import { NotFoundPage } from './NotFoundPage';

export function ContactFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { contactById, createContact, updateContact, today, prefs } = useAppData();
  const existing = id ? contactById(id) : undefined;
  if (id && !existing) return <NotFoundPage />;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={existing ? `Edit ${existing.full_name}` : 'Add a person'} subtitle={existing ? undefined : 'Someone you would like to stay close to.'} />
      <ContactForm
        initial={existing}
        defaults={prefs?.checkin_defaults}
        today={today}
        submitLabel={existing ? 'Save changes' : 'Add person'}
        onCancel={() => navigate(-1)}
        onSubmit={async (input) => {
          if (existing) {
            await updateContact(existing.id, input);
            navigate(`/people/${existing.id}`);
          } else {
            const c = await createContact(input);
            navigate(`/people/${c.id}`, { replace: true });
          }
        }}
      />
    </div>
  );
}
