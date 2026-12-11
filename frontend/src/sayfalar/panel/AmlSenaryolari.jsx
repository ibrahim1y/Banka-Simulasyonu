// Kara para aklama örüntülerini (parçalama, katır, hızlı geçiş) analiz eder ve para akış ağını SVG ile çizer.
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { apiAl } from '../../api.js';
import { HataKutusu, Kutu, Yukleniyor, birincilDugme, girdiSinifi, ikincilDugme } from '../../bilesenler/ortak.jsx';
import { kurusuBicimle } from '../../para.js';

const ORUNTU_TURLERI = ['PARCALAMA', 'KATIR', 'HIZLI_GECIS'];

const VARSAYILAN_BASLIKLAR = {
  PARCALAMA: 'Parçalama (eşik altı havaleler)',
  KATIR: 'Katır hesap',
  HIZLI_GECIS: 'Hızlı geçiş',
};

const zamanBicimle = (sn) => {
  if (!sn) return '—';
  return new Date(sn * 1000).toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const kisaTutar = (kurus) => {
  const tl = Math.abs(kurus ?? 0) / 100;
  if (tl >= 1_000_000) return `${(tl / 1_000_000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} Mn TL`;
  if (tl >= 1_000) return `${(tl / 1_000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} B TL`;
  return kurusuBicimle(kurus ?? 0);
};

const kisalt = (metin, enCok) => {
  const deger = String(metin ?? '').trim();
  if (deger.length <= enCok) return deger;
  return `${deger.slice(0, Math.max(1, enCok - 1))}…`;
};

const riskRozetSinifi = (risk) => {
  if (risk >= 80) return 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300';
  if (risk >= 60) return 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200';
  return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
};

// Düğümleri katmanlı (gönderen → aracı → alan) ya da tek katmansa dairesel yerleşimle konumlandırır.
const yerlesimHesapla = (dugumler, kenarlar) => {
  const genislik = 900;
  const n = dugumler.length;
  if (n === 0) return { genislik, yukseklik: 240, konumlar: new Map(), yaricap: 16 };

  const gelenSayisi = new Map();
  const gidenSayisi = new Map();
  for (const d of dugumler) {
    gelenSayisi.set(d.id, 0);
    gidenSayisi.set(d.id, 0);
  }
  for (const k of kenarlar) {
    gidenSayisi.set(k.kaynak, (gidenSayisi.get(k.kaynak) ?? 0) + 1);
    gelenSayisi.set(k.hedef, (gelenSayisi.get(k.hedef) ?? 0) + 1);
  }

  const sol = [];
  const orta = [];
  const sag = [];

  for (const d of dugumler) {
    const gelen = (gelenSayisi.get(d.id) ?? 0) > 0 || (d.gelen_kurus ?? 0) > 0;
    const giden = (gidenSayisi.get(d.id) ?? 0) > 0 || (d.giden_kurus ?? 0) > 0;
    if (giden && !gelen) sol.push(d);
    else if (gelen && !giden) sag.push(d);
    else orta.push(d);
  }

  const doluKatman = [sol, orta, sag].filter((l) => l.length > 0).length;
  const yaricap = n > 40 ? 9 : n > 20 ? 12 : 16;
  const konumlar = new Map();

  // Tek katman varsa (ör. döngü) veya çok sayıda düğüm tek katmanda toplanmışsa vurgulu düğümü merkeze al.
  if (doluKatman <= 1 || Math.max(sol.length, orta.length, sag.length) > 18) {
    const vurguluOlanlar = dugumler.filter((d) => d.vurgulu);
    const digerleri = dugumler.filter((d) => !d.vurgulu);
    const yukseklik = n > 30 ? 640 : 460;
    const merkezX = genislik / 2;
    const merkezY = yukseklik / 2;

    if (vurguluOlanlar.length === 1) {
      konumlar.set(vurguluOlanlar[0].id, { x: merkezX, y: merkezY });
    } else if (vurguluOlanlar.length > 1) {
      const rIc = 65;
      vurguluOlanlar.forEach((d, i) => {
        const aci = (2 * Math.PI * i) / vurguluOlanlar.length - Math.PI / 2;
        konumlar.set(d.id, { x: merkezX + rIc * Math.cos(aci), y: merkezY + rIc * Math.sin(aci) });
      });
    }

    const cevre = vurguluOlanlar.length > 0 ? digerleri : dugumler;
    const halkaAdedi = cevre.length > 26 ? 2 : 1;
    const icHalkaSayisi = halkaAdedi === 2 ? Math.ceil(cevre.length * 0.42) : cevre.length;

    cevre.forEach((d, i) => {
      const disMi = halkaAdedi === 2 && i >= icHalkaSayisi;
      const indeks = disMi ? i - icHalkaSayisi : i;
      const toplam = disMi ? cevre.length - icHalkaSayisi : icHalkaSayisi;
      const aci = (2 * Math.PI * indeks) / Math.max(toplam, 1) - Math.PI / 2 + (disMi ? 0.15 : 0);
      const rx = disMi ? 375 : halkaAdedi === 2 ? 235 : 330;
      const ry = disMi ? yukseklik * 0.41 : halkaAdedi === 2 ? yukseklik * 0.25 : yukseklik * 0.37;
      konumlar.set(d.id, {
        x: merkezX + rx * Math.cos(aci),
        y: merkezY + ry * Math.sin(aci),
      });
    });

    return { genislik, yukseklik, konumlar, yaricap };
  }

  // Katmanlı yerleşim: yalnız gönderenler solda, aracılar ortada, yalnız alanlar sağda.
  const sutunlar = [
    { liste: sol, x: 150 },
    { liste: orta, x: 450 },
    { liste: sag, x: 750 },
  ].filter((s) => s.liste.length > 0);

  if (sutunlar.length === 2) {
    sutunlar[0].x = 220;
    sutunlar[1].x = 680;
  }

  const enKalabalik = Math.max(...sutunlar.map((s) => s.liste.length), 1);
  const satirAraligi = enKalabalik > 10 ? 52 : 70;
  const yukseklik = Math.max(300, enKalabalik * satirAraligi + 70);

  for (const sutun of sutunlar) {
    const ustBosluk = (yukseklik - (sutun.liste.length - 1) * satirAraligi) / 2;
    sutun.liste.forEach((d, i) => {
      konumlar.set(d.id, {
        x: sutun.x,
        y: ustBosluk + i * satirAraligi,
      });
    });
  }

  return { genislik, yukseklik, konumlar, yaricap };
};

// Bulgular ve Hesap Ağı bölümlerinde ortak kullanılan duyarlı SVG para akış ağı.
function ParaAkisAgi({ dugumler = [], kenarlar = [], baslik, altBaslik }) {
  const okId = useId();
  const [seciliDugumId, setSeciliDugumId] = useState(null);

  const { genislik, yukseklik, konumlar, yaricap } = useMemo(
    () => yerlesimHesapla(dugumler, kenarlar),
    [dugumler, kenarlar],
  );

  const enYuksekTutar = useMemo(
    () => Math.max(...kenarlar.map((k) => k.toplam_kurus ?? 0), 1),
    [kenarlar],
  );

  const seciliDugum = useMemo(
    () => dugumler.find((d) => d.id === seciliDugumId) ?? null,
    [dugumler, seciliDugumId],
  );

  const ciftYonluSet = useMemo(() => {
    const anahtarlar = new Set(kenarlar.map((k) => `${k.kaynak}->${k.hedef}`));
    const cift = new Set();
    for (const k of kenarlar) {
      if (anahtarlar.has(`${k.hedef}->${k.kaynak}`)) cift.add(`${k.kaynak}->${k.hedef}`);
    }
    return cift;
  }, [kenarlar]);

  if (dugumler.length === 0) {
    return (
      <p className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
        Görüntülenecek para akışı bulunamadı.
      </p>
    );
  }

  const cokDugum = dugumler.length > 24;
  const etiketSiniri = dugumler.length > 35 ? 9 : cokDugum ? 12 : 18;
  const kenarEtiketiGoster = kenarlar.length <= 24;

  return (
    <div className="space-y-3">
      {(baslik || altBaslik) && (
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          {baslik && <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{baslik}</h3>}
          {altBaslik && <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">{altBaslik}</span>}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60">
        <svg
          viewBox={`0 0 ${genislik} ${yukseklik}`}
          role="img"
          aria-label={baslik || 'Para akış ağı'}
          className="h-auto w-full select-none"
        >
          <defs>
            <marker
              id={okId}
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" className="fill-slate-500 dark:fill-slate-400" />
            </marker>
          </defs>

          {kenarlar.map((kenar, indeks) => {
            const p1 = konumlar.get(kenar.kaynak);
            const p2 = konumlar.get(kenar.hedef);
            if (!p1 || !p2) return null;

            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            const mesafe = Math.hypot(dx, dy) || 1;
            const kalinlik = Number((2 + ((kenar.toplam_kurus ?? 0) / enYuksekTutar) * 6).toFixed(2));
            const baslangicPay = yaricap + 3;
            const bitisPay = yaricap + 7;

            const x1 = p1.x + (dx / mesafe) * baslangicPay;
            const y1 = p1.y + (dy / mesafe) * baslangicPay;
            const x2 = p2.x - (dx / mesafe) * bitisPay;
            const y2 = p2.y - (dy / mesafe) * bitisPay;

            const ciftYon = ciftYonluSet.has(`${kenar.kaynak}->${kenar.hedef}`);
            const egim = ciftYon ? 22 : 0;
            const nx = -dy / mesafe;
            const ny = dx / mesafe;
            const kx = (x1 + x2) / 2 + nx * egim;
            const ky = (y1 + y2) / 2 + ny * egim;
            const etiketX = (x1 + 2 * kx + x2) / 4;
            const etiketY = (y1 + 2 * ky + y2) / 4 - 5;

            const yol = ciftYon ? `M ${x1} ${y1} Q ${kx} ${ky} ${x2} ${y2}` : `M ${x1} ${y1} L ${x2} ${y2}`;

            return (
              <g key={`${kenar.kaynak}-${kenar.hedef}-${indeks}`}>
                <path
                  d={yol}
                  fill="none"
                  strokeWidth={kalinlik}
                  strokeLinecap="round"
                  markerEnd={`url(#${okId})`}
                  className="stroke-teal-600/55 transition-opacity hover:stroke-teal-700 dark:stroke-teal-400/55 dark:hover:stroke-teal-300"
                >
                  <title>
                    {`${kurusuBicimle(kenar.toplam_kurus ?? 0)} (${kenar.adet ?? 1} işlem) · ${zamanBicimle(kenar.ilk)} – ${zamanBicimle(kenar.son)}`}
                  </title>
                </path>
                {kenarEtiketiGoster && (
                  <text
                    x={etiketX}
                    y={etiketY}
                    textAnchor="middle"
                    className="pointer-events-none fill-slate-700 text-[10px] font-medium dark:fill-slate-300"
                  >
                    {kisaTutar(kenar.toplam_kurus)}
                  </text>
                )}
              </g>
            );
          })}

          {dugumler.map((dugum) => {
            const p = konumlar.get(dugum.id);
            if (!p) return null;
            const secili = seciliDugumId === dugum.id;
            const r = dugum.vurgulu ? yaricap + 3 : yaricap;

            return (
              <g
                key={dugum.id}
                transform={`translate(${p.x}, ${p.y})`}
                onClick={() => setSeciliDugumId((onceki) => (onceki === dugum.id ? null : dugum.id))}
                className="cursor-pointer"
              >
                <title>
                  {`${dugum.etiket} (${dugum.numara}) · Gelen: ${kurusuBicimle(dugum.gelen_kurus ?? 0)} · Giden: ${kurusuBicimle(dugum.giden_kurus ?? 0)}`}
                </title>
                <circle
                  r={r}
                  strokeWidth={secili ? 3 : 2}
                  className={
                    dugum.vurgulu
                      ? 'fill-rose-600 stroke-white dark:fill-rose-500 dark:stroke-slate-900'
                      : 'fill-teal-600 stroke-white dark:fill-teal-500 dark:stroke-slate-900'
                  }
                />
                <text
                  y={r + (cokDugum ? 11 : 13)}
                  textAnchor="middle"
                  className={`pointer-events-none fill-slate-900 font-semibold dark:fill-slate-100 ${
                    cokDugum ? 'text-[9px]' : 'text-[11px]'
                  }`}
                >
                  {kisalt(dugum.etiket, etiketSiniri)}
                </text>
                {!cokDugum && dugum.numara && (
                  <text
                    y={r + 25}
                    textAnchor="middle"
                    className="pointer-events-none fill-slate-500 text-[10px] dark:fill-slate-400"
                  >
                    {kisalt(dugum.numara, 16)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-600 dark:bg-rose-500" />
            Vurgulu hesap
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-teal-600 dark:bg-teal-500" />
            İlgili hesap
          </span>
        </div>
        <span>Ayrıntı için düğüme tıklayın veya üzerine gelin.</span>
      </div>

      {seciliDugum && (
        <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900">
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            {seciliDugum.etiket} <span className="font-normal text-slate-500 dark:text-slate-400">({seciliDugum.numara})</span>
          </p>
          <p className="mt-1 text-slate-600 dark:text-slate-300">
            Gelen: <span className="font-semibold">{kurusuBicimle(seciliDugum.gelen_kurus ?? 0)}</span>
            {' · '}
            Giden: <span className="font-semibold">{kurusuBicimle(seciliDugum.giden_kurus ?? 0)}</span>
          </p>
        </div>
      )}
    </div>
  );
}

export default function AmlSenaryolari() {
  const [ornek, setOrnek] = useState(true);
  const [gun, setGun] = useState(7);
  const [veri, setVeri] = useState(null);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState(null);
  const [seciliTur, setSeciliTur] = useState(null);
  const [seciliBulguIndeks, setSeciliBulguIndeks] = useState(0);

  const [hesapIdGirdi, setHesapIdGirdi] = useState('');
  const [agSonuc, setAgSonuc] = useState(null);
  const [agYukleniyor, setAgYukleniyor] = useState(false);
  const [agHata, setAgHata] = useState(null);

  const analizEt = useCallback(async (hedefGun = gun, hedefOrnek = ornek) => {
    setYukleniyor(true);
    setHata(null);
    try {
      const yanit = await apiAl(`/api/panel/aml?gun=${hedefGun}&ornek=${hedefOrnek}`);
      setVeri(yanit);
      setSeciliTur(null);
      setSeciliBulguIndeks(0);
    } catch (e) {
      setHata(e.message);
    } finally {
      setYukleniyor(false);
    }
  }, [gun, ornek]);

  // İlk açılışta örnek senaryo yüklenir; durum yalnızca yanıt gelince güncellenir.
  useEffect(() => {
    let iptal = false;
    apiAl('/api/panel/aml?gun=7&ornek=true')
      .then(
        (yanit) => !iptal && setVeri(yanit),
        (e) => !iptal && setHata(e.message),
      )
      .finally(() => !iptal && setYukleniyor(false));
    return () => {
      iptal = true;
    };
  }, []);

  const gunSecenekleri =
    Array.isArray(veri?.esikler?.gun_secenekleri) && veri.esikler.gun_secenekleri.length > 0
      ? veri.esikler.gun_secenekleri
      : [7, 30];

  const bildirimEsigiMetin = veri?.esikler?.bildirim_esigi_kurus
    ? kurusuBicimle(veri.esikler.bildirim_esigi_kurus)
    : 'bildirim eşiğinin';

  const oruntuAciklamalari = {
    PARCALAMA: `Aynı gönderen 24 saatte bildirim eşiğinin (${bildirimEsigiMetin}) hemen altında en az 3 havale yapar.`,
    KATIR: '48 saatte en az 4 farklı göndericiden toplayıp 24 saatte %80 ve üzerini dağıtan hesap.',
    HIZLI_GECIS: "Paranın en az 3 hesaptan 2'şer saat içinde %90 ve üzeri korunarak geçmesi.",
  };

  const tumBulgular = veri?.bulgular ?? [];
  const gorunenBulgular = seciliTur ? tumBulgular.filter((b) => b.tur === seciliTur) : tumBulgular;
  const seciliBulgu = gorunenBulgular[seciliBulguIndeks] ?? gorunenBulgular[0] ?? null;

  const hesapAginiGetir = async (olay) => {
    olay.preventDefault();
    const temiz = hesapIdGirdi.trim();
    if (!/^\d+$/.test(temiz)) {
      setAgHata('Lütfen geçerli bir sayısal hesap numarası girin.');
      setAgSonuc(null);
      return;
    }
    setAgYukleniyor(true);
    setAgHata(null);
    try {
      const yanit = await apiAl(`/api/panel/aml/ag/${temiz}?gun=${gun}`);
      setAgSonuc(yanit);
    } catch (e) {
      setAgSonuc(null);
      setAgHata(e.durum === 404 ? 'Hesap bulunamadı' : e.message);
    } finally {
      setAgYukleniyor(false);
    }
  };

  return (
    <div className="space-y-5">
      <Kutu
        baslik="AML senaryo analizi"
        sag={
          veri && (
            <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
              İncelenen havale: {(veri.incelenen_havale ?? 0).toLocaleString('tr-TR')}
            </span>
          )
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="Veri kaynağı"
              className="inline-flex rounded-full bg-slate-100 p-1 dark:bg-slate-800"
            >
              <button
                type="button"
                onClick={() => setOrnek(true)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  ornek
                    ? 'bg-teal-700 text-white dark:bg-teal-600'
                    : 'text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                Örnek senaryo
              </button>
              <button
                type="button"
                onClick={() => setOrnek(false)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  !ornek
                    ? 'bg-teal-700 text-white dark:bg-teal-600'
                    : 'text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                Gerçek veri
              </button>
            </div>

            <div
              role="group"
              aria-label="Dönem"
              className="inline-flex rounded-full bg-slate-100 p-1 dark:bg-slate-800"
            >
              {gunSecenekleri.map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGun(g)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold tabular-nums transition-colors ${
                    gun === g
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  Son {g} gün
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={yukleniyor}
            onClick={() => analizEt(gun, ornek)}
            className={birincilDugme}
          >
            {yukleniyor ? 'Analiz ediliyor…' : 'Analiz et'}
          </button>
        </div>

        {hata && (
          <div className="mt-4">
            <HataKutusu mesaj={hata} tekrarDene={() => analizEt(gun, ornek)} />
          </div>
        )}

        {yukleniyor && !veri && (
          <div className="mt-4">
            <Yukleniyor metin="Örüntüler taranıyor…" />
          </div>
        )}

        {veri && (
          <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-3">
            {ORUNTU_TURLERI.map((tur) => {
              const sayi = veri.sayilar?.[tur] ?? 0;
              const baslik = veri.basliklar?.[tur] ?? VARSAYILAN_BASLIKLAR[tur];
              const aktifFiltre = seciliTur === tur;

              return (
                <button
                  key={tur}
                  type="button"
                  onClick={() => {
                    setSeciliTur((onceki) => (onceki === tur ? null : tur));
                    setSeciliBulguIndeks(0);
                  }}
                  className={`rounded-2xl border p-4 text-left transition-colors ${
                    aktifFiltre
                      ? 'border-teal-600 bg-teal-50/70 dark:border-teal-500 dark:bg-teal-950/40'
                      : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100/80 dark:border-slate-800 dark:bg-slate-800/40 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{baslik}</span>
                    <span className="text-2xl font-bold text-teal-700 tabular-nums dark:text-teal-300">
                      {sayi.toLocaleString('tr-TR')}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {oruntuAciklamalari[tur]}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </Kutu>

      {veri && (
        <Kutu
          baslik="Bulgular ve para akış ağı"
          sag={
            seciliTur && (
              <button
                type="button"
                onClick={() => {
                  setSeciliTur(null);
                  setSeciliBulguIndeks(0);
                }}
                className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-300"
              >
                Tüm bulguları göster ({tumBulgular.length})
              </button>
            )
          }
        >
          {gorunenBulgular.length === 0 ? (
            <p className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
              {!veri.ornek
                ? 'Seçilen dönemde şüpheli örüntü bulunamadı. Örnek senaryo ile kuralların nasıl çalıştığını görebilirsiniz.'
                : 'Seçilen filtrede bulgu bulunamadı.'}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="space-y-2.5 lg:col-span-5">
                {gorunenBulgular.map((bulgu, indeks) => {
                  const secili = seciliBulgu === bulgu;
                  return (
                    <button
                      key={`${bulgu.tur}-${bulgu.merkez?.id ?? indeks}-${indeks}`}
                      type="button"
                      onClick={() => setSeciliBulguIndeks(indeks)}
                      className={`w-full rounded-2xl border p-3.5 text-left transition-colors ${
                        secili
                          ? 'border-teal-600 bg-teal-50/70 dark:border-teal-500 dark:bg-teal-950/40'
                          : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-teal-700 dark:text-teal-300">
                            {veri.basliklar?.[bulgu.tur] ?? VARSAYILAN_BASLIKLAR[bulgu.tur] ?? bulgu.tur}
                          </p>
                          {/* Tür satırı başlığı zaten gösterdiği için burada merkez hesap yazılır. */}
                          <p className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {bulgu.merkez ? `${bulgu.merkez.etiket} ${bulgu.merkez.numara ?? ''}`.trim() : bulgu.baslik}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${riskRozetSinifi(bulgu.risk ?? 0)}`}
                        >
                          Risk {bulgu.risk ?? 0}
                        </span>
                      </div>

                      <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        {bulgu.aciklama}
                      </p>

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {kurusuBicimle(bulgu.toplam_kurus ?? 0)}
                        </span>
                        <span>{bulgu.hesap_sayisi ?? 0} hesap</span>
                        <span>{bulgu.islem_sayisi ?? 0} işlem</span>
                      </div>

                      <p className="mt-1 text-[11px] text-slate-400 tabular-nums dark:text-slate-500">
                        {bulgu.merkez?.etiket ? `${bulgu.merkez.etiket} (${bulgu.merkez.numara}) · ` : ''}
                        {zamanBicimle(bulgu.ilk)} – {zamanBicimle(bulgu.son)}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="lg:col-span-7">
                {seciliBulgu && (
                  <ParaAkisAgi
                    dugumler={seciliBulgu.ag?.dugumler ?? []}
                    kenarlar={seciliBulgu.ag?.kenarlar ?? []}
                    baslik={seciliBulgu.baslik}
                    altBaslik={`${kurusuBicimle(seciliBulgu.toplam_kurus ?? 0)} · ${seciliBulgu.islem_sayisi ?? 0} işlem`}
                  />
                )}
              </div>
            </div>
          )}
        </Kutu>
      )}

      <Kutu baslik="Hesap ağı">
        <form onSubmit={hesapAginiGetir} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label htmlFor="aml-hesap-id" className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Hesap numarası (sayısal hesap kimliği)
            </label>
            <input
              id="aml-hesap-id"
              type="text"
              inputMode="numeric"
              value={hesapIdGirdi}
              onChange={(e) => setHesapIdGirdi(e.target.value)}
              placeholder="Örn. 1042"
              className={girdiSinifi}
            />
          </div>
          <button type="submit" disabled={agYukleniyor} className={ikincilDugme}>
            {agYukleniyor ? 'Yükleniyor…' : `2 adımlık ağı getir (${gun} gün)`}
          </button>
        </form>

        {agHata && (
          <div className="mt-4">
            <HataKutusu mesaj={agHata} />
          </div>
        )}

        {agYukleniyor && (
          <div className="mt-4">
            <Yukleniyor metin="Hesap ağı çiziliyor…" />
          </div>
        )}

        {agSonuc && !agYukleniyor && (
          <div className="mt-5">
            <ParaAkisAgi
              dugumler={agSonuc.dugumler ?? []}
              kenarlar={agSonuc.kenarlar ?? []}
              baslik={`Hesap #${agSonuc.hesap_id} — 2 adımlık para akışı`}
              altBaslik={`Son ${agSonuc.gun} gün · ${(agSonuc.islem_sayisi ?? 0).toLocaleString('tr-TR')} işlem`}
            />
          </div>
        )}
      </Kutu>

      <p className="text-center text-xs text-slate-500 dark:text-slate-400">
        Eşikler kurgusaldır; analiz yalnızca okur, hiçbir işlemi değiştirmez.
      </p>
    </div>
  );
}
