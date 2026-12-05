// /kartlar adresi kredi kartı varsa /kartlar/kredi, yoksa /kartlar/banka ekranına yönlendirir.
import { Navigate, useOutletContext } from 'react-router';

export default function KartlarBolumu() {
  const { ben } = useOutletContext();
  const krediKartiVar = ben.kartlar.some((k) => k.tur === 'KREDI');

  return <Navigate to={krediKartiVar ? '/kartlar/kredi' : '/kartlar/banka'} replace />;
}
