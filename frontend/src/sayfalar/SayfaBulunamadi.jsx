import { Link } from 'react-router';

// Tanımsız bir adres açılınca gösterilir.
export default function SayfaBulunamadi() {
  return (
    <section className="space-y-3">
      <h1 className="text-2xl font-bold">Sayfa bulunamadı</h1>
      <Link to="/" className="text-teal-700 underline dark:text-teal-400">
        Hesabım sayfasına dön
      </Link>
    </section>
  );
}
