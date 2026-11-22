// Her sayfanın en üstünde sabit duran uyarı. Sitenin gerçek bir banka olmadığı her an görünür olmalı.
export default function SimulasyonBandi() {
  return (
    <div role="note" className="sticky top-0 z-50 bg-amber-300 px-4 py-1.5 text-center text-xs font-semibold text-amber-950 sm:text-sm">
      Bu bir simülasyondur. Gerçek bankacılık işlemi yapılmaz; hesaplar, kartlar ve kişiler kurgusaldır.
    </div>
  );
}
