// Vadeli mevduat, kumbara aylık tahmini getiri ve tüketici kredisi ödeme planı için saf hesap yardımcıları.

const ONBINDE_BOLEN = 10_000;
const YIL_GUN = 365;
const AYLIK_GUN = 30;
const VARSAYILAN_KKDF = 0.15;
const VARSAYILAN_BSMV = 0.15;

// On binde bir cinsinden oranı Türkçe yüzde metnine çevirir (ör. 3800 -> "%38,00", kisa=true ise 3000 -> "%30").
export const oranYuzdeBicimle = (onbinde, kisa = false) => {
  const yuzde = Number(onbinde) / 100;
  if (!Number.isFinite(yuzde)) return '%0';
  const metin = kisa
    ? yuzde.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
    : yuzde.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `%${metin}`;
};

// Vadeli mevduat brüt faiz, stopaj, net faiz ve vade sonu toplamını kuruş cinsinden aşağı yuvarlayarak hesaplar.
export const vadeliFaiz = (anaparaKurus, yillikFaizOnbinde, vadeGun, stopajOnbinde) => {
  if (!Number.isInteger(anaparaKurus) || anaparaKurus <= 0) return null;
  if (!Number.isInteger(vadeGun) || vadeGun <= 0) return null;
  if (!Number.isFinite(yillikFaizOnbinde) || yillikFaizOnbinde < 0) return null;
  if (!Number.isFinite(stopajOnbinde) || stopajOnbinde < 0) return null;

  const brutFaizKurus = Math.floor((anaparaKurus * yillikFaizOnbinde * vadeGun) / (ONBINDE_BOLEN * YIL_GUN));
  const stopajKurus = Math.floor((brutFaizKurus * stopajOnbinde) / ONBINDE_BOLEN);
  const netFaizKurus = brutFaizKurus - stopajKurus;
  const vadeSonuToplamKurus = anaparaKurus + netFaizKurus;

  return {
    brutFaizKurus,
    stopajKurus,
    netFaizKurus,
    vadeSonuToplamKurus,
  };
};

// Kumbara bakiyesinin 30 günlük tahmini net faizini stopaj düşülerek kuruş cinsinden hesaplar.
export const aylikNetFaiz = (bakiyeKurus, yillikFaizOnbinde, stopajOnbinde) => {
  if (!Number.isFinite(bakiyeKurus) || bakiyeKurus <= 0) return 0;
  if (!Number.isFinite(yillikFaizOnbinde) || yillikFaizOnbinde <= 0) return 0;
  if (!Number.isFinite(stopajOnbinde) || stopajOnbinde < 0) return 0;

  const brutFaizKurus = Math.floor((bakiyeKurus * yillikFaizOnbinde * AYLIK_GUN) / (ONBINDE_BOLEN * YIL_GUN));
  const stopajKurus = Math.floor((brutFaizKurus * stopajOnbinde) / ONBINDE_BOLEN);
  return brutFaizKurus - stopajKurus;
};

// Tüketici kredisi için KKDF ve BSMV dahil aylık taksit, toplam geri ödeme ve ay bazlı ödeme planını üretir.
export const krediPlani = (
  anaparaKurus,
  vadeAy,
  aylikFaizYuzde,
  kkdfOrani = VARSAYILAN_KKDF,
  bsmvOrani = VARSAYILAN_BSMV,
) => {
  if (!Number.isInteger(anaparaKurus) || anaparaKurus <= 0) return null;
  if (!Number.isInteger(vadeAy) || vadeAy < 1) return null;
  if (!Number.isFinite(aylikFaizYuzde) || aylikFaizYuzde < 0) return null;
  if (!Number.isFinite(kkdfOrani) || kkdfOrani < 0 || !Number.isFinite(bsmvOrani) || bsmvOrani < 0) return null;

  const akdiOran = aylikFaizYuzde / 100;
  const efektifOran = akdiOran * (1 + kkdfOrani + bsmvOrani);
  const taksitHam =
    efektifOran === 0
      ? anaparaKurus / vadeAy
      : (anaparaKurus * efektifOran) / (1 - Math.pow(1 + efektifOran, -vadeAy));

  const satirlar = [];
  let kalanAnapara = anaparaKurus;
  let toplamOdemeKurus = 0;
  let toplamFaizKurus = 0;
  let toplamKkdfKurus = 0;
  let toplamBsmvKurus = 0;

  for (let ay = 1; ay <= vadeAy; ay += 1) {
    const faizKurus = Math.round(kalanAnapara * akdiOran);
    const kkdfKurus = Math.round(faizKurus * kkdfOrani);
    const bsmvKurus = Math.round(faizKurus * bsmvOrani);
    const vergiVeFaiz = faizKurus + kkdfKurus + bsmvKurus;

    let anaparaOdemeKurus;
    let taksitKurus;

    if (ay === vadeAy) {
      anaparaOdemeKurus = kalanAnapara;
      taksitKurus = anaparaOdemeKurus + vergiVeFaiz;
      kalanAnapara = 0;
    } else {
      taksitKurus = Math.round(taksitHam);
      anaparaOdemeKurus = Math.min(kalanAnapara, Math.max(0, taksitKurus - vergiVeFaiz));
      kalanAnapara -= anaparaOdemeKurus;
    }

    toplamOdemeKurus += taksitKurus;
    toplamFaizKurus += faizKurus;
    toplamKkdfKurus += kkdfKurus;
    toplamBsmvKurus += bsmvKurus;

    satirlar.push({
      ay,
      taksitKurus,
      faizKurus,
      kkdfKurus,
      bsmvKurus,
      anaparaKurus: anaparaOdemeKurus,
      kalanAnaparaKurus: kalanAnapara,
    });
  }

  return {
    aylikTaksitKurus: Math.round(taksitHam),
    efektifAylikOranYuzde: efektifOran * 100,
    toplamOdemeKurus,
    toplamFaizKurus,
    toplamKkdfKurus,
    toplamBsmvKurus,
    toplamFaizVergiKurus: toplamFaizKurus + toplamKkdfKurus + toplamBsmvKurus,
    satirlar,
  };
};
