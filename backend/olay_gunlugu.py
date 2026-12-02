# Ziyaretçi olaylarının kalıcı günlüğü.
#
# Simülasyonun kendi olayları tohumdan yeniden üretilebilir, ziyaretçinin yaptıkları üretilemez. Bu yüzden her ziyaretçi
# olayı (müşteri açma, havale, kart harcaması...) sırasıyla bu günlüğe yazılır ve sunucu her açılışta günlüğü yeniden oynatır.
#
# - DATABASE_URL ortam değişkeni varsa günlük Postgres'te tutulur (yayında Neon). Sunucu yeniden kurulsa da kaybolmaz.
# - Yoksa yerel bir SQLite dosyası kullanılır (geliştirme). Bu dosya çalışma veritabanından ayrıdır; o her açılışta sıfırlanır.
#
# Günlükte kişisel veri yoktur: ziyaretçinin anahtarı yerine yalnızca özeti (hash) saklanır.
import json
import logging
import os
import sqlite3
import threading
from pathlib import Path

from simulasyon import KayitliOlay

gunluk = logging.getLogger("banka.olay_gunlugu")


class SqliteOlayGunlugu:
    def __init__(self, yol: str | Path = ":memory:"):
        self.db = sqlite3.connect(yol, check_same_thread=False)
        self._kilit = threading.Lock()
        with self.db:
            self.db.execute(
                "CREATE TABLE IF NOT EXISTS ziyaretci_olaylari ("
                " sira INTEGER PRIMARY KEY AUTOINCREMENT, zaman INTEGER NOT NULL, tur TEXT NOT NULL, veri TEXT NOT NULL)")

    def ekle(self, zaman: int, tur: str, veri: dict) -> int:
        with self._kilit, self.db:
            return self.db.execute("INSERT INTO ziyaretci_olaylari (zaman, tur, veri) VALUES (?, ?, ?)",
                                   (zaman, tur, json.dumps(veri, ensure_ascii=False))).lastrowid

    def denetle(self) -> None:
        with self._kilit:
            self.db.execute("SELECT 1")

    def olaylar(self, sonra: int) -> list[KayitliOlay]:
        with self._kilit:
            satirlar = self.db.execute(
                "SELECT sira, zaman, tur, veri FROM ziyaretci_olaylari WHERE zaman > ? ORDER BY sira", (sonra,)).fetchall()
        return [KayitliOlay(s[0], s[1], s[2], json.loads(s[3])) for s in satirlar]


class PostgresOlayGunlugu:
    def __init__(self, adres: str):
        import psycopg  # yalnızca yayında gerekir

        self._psycopg = psycopg
        self.adres = adres
        self._kilit = threading.Lock()
        self._baglanti = None
        with self._kilit:
            with self._bagla().cursor() as imlec:
                imlec.execute(
                    "CREATE TABLE IF NOT EXISTS ziyaretci_olaylari ("
                    " sira BIGSERIAL PRIMARY KEY, zaman BIGINT NOT NULL, tur TEXT NOT NULL, veri JSONB NOT NULL)")

    def _bagla(self):
        # Neon'un ücretsiz planı boşta kalan bağlantıyı kapatabilir; kopmuş bağlantı yeniden açılır.
        if self._baglanti is None or self._baglanti.closed:
            # Hazırlanmış sorgular kapalı; Neon'un bağlantı havuzu (PgBouncer) adresiyle de sorunsuz çalışsın.
            self._baglanti = self._psycopg.connect(self.adres, autocommit=True, connect_timeout=15, prepare_threshold=None)
        return self._baglanti

    def _calistir(self, sorgu: str, parametreler: tuple):
        for deneme in range(2):
            try:
                with self._bagla().cursor() as imlec:
                    imlec.execute(sorgu, parametreler)
                    return imlec.fetchall() if imlec.description else None
            except self._psycopg.OperationalError:
                self._baglanti = None
                if deneme == 1:
                    raise
                gunluk.warning("Olay günlüğü bağlantısı koptu, yeniden deneniyor")
        return None

    def ekle(self, zaman: int, tur: str, veri: dict) -> int:
        with self._kilit:
            return self._calistir("INSERT INTO ziyaretci_olaylari (zaman, tur, veri) VALUES (%s, %s, %s) RETURNING sira",
                                  (zaman, tur, json.dumps(veri, ensure_ascii=False)))[0][0]

    def denetle(self) -> None:
        with self._kilit:
            self._calistir("SELECT 1", ())

    def olaylar(self, sonra: int) -> list[KayitliOlay]:
        with self._kilit:
            satirlar = self._calistir(
                "SELECT sira, zaman, tur, veri FROM ziyaretci_olaylari WHERE zaman > %s ORDER BY sira", (sonra,))
        return [KayitliOlay(s[0], s[1], s[2], s[3] if isinstance(s[3], dict) else json.loads(s[3])) for s in satirlar]


def hata_ozeti(hata: Exception) -> str:
    """Günlüklere yazılabilecek hata özeti. Adres yanlış biçimdeyse psycopg mesajı adresi (şifreyle) aynen içerir;
    bu yüzden ayrıntı yalnızca bağlantı hatalarında verilir."""
    if any(sinif.__name__ == "OperationalError" for sinif in type(hata).__mro__):
        return f"{type(hata).__name__}: {hata}"
    return f"{type(hata).__name__} (adresin biçimini denetleyin: postgresql:// ile başlamalı, tırnak veya ek metin içermemeli)"


def gunluk_ac(yerel_yol: Path):
    adres = os.environ.get("DATABASE_URL")
    if adres:
        gunluk.info("Ziyaretçi olay günlüğü: Postgres")
        return PostgresOlayGunlugu(adres)
    gunluk.info("Ziyaretçi olay günlüğü: %s", yerel_yol)
    return SqliteOlayGunlugu(yerel_yol)
