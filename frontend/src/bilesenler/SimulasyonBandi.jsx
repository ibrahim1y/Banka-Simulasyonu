// Her sayfanın en üstünde sabit duran uyarı. Sitenin gerçek bir banka olmadığı her an görünür olmalı.
export default function SimulasyonBandi() {
  return (
    <div role="note" className="sticky top-0 z-50 bg-slate-900 px-4 py-2 text-center text-xs font-medium text-slate-100 dark:bg-slate-800 sm:text-[13px]">
      Bu bir simülasyondur. Gerçek bankacılık işlemi yapılmaz; hesaplar, kartlar ve kişiler kurgusaldır.
    </div>
  );
}
