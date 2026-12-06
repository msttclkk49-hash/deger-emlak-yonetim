# DEĞER GAYRİMENKUL – günlük şifreli veritabanı yedeği

Durum: GitHub Actions iş akışı kuruldu; **iki GitHub Actions secret eklenmeden çalışmaz**. İlk başarılı koşu ve geri yükleme doğrulanmadan yedekleme tamamlandı sayılmaz.

## Tek seferlik kurulum

GitHub deposunda Settings > Secrets and variables > Actions > New repository secret:

1. `SUPABASE_BACKUP_DATABASE_URL`: Supabase Dashboard > Connect bölümünden alınan **Postgres doğrudan veya session pooler bağlantı adresi**. Tam bağlantı dizesini sadece GitHub secret alanına yapıştırın, sohbet veya depoya koymayın. GitHub Actions IPv4 ile çalışır; doğrudan bağlantı IPv6 gerektiriyorsa session pooler kullanın.
2. `BACKUP_ENCRYPTION_PASSWORD`: Rastgele oluşturulmuş en az 24 karakterli, ayrı ve güçlü bir parola. Apple Parolalar'da saklayın. Kaybedilirse şifreli yedekler açılamaz.

Actions > Encrypted daily database backup > Run workflow ile ilk çalıştırmayı yapın; başarılı koşunun artifact dosyasını kaydettiğini ve şifresiyle geri okunabildiğini doğrulayın.

Her gün 02:15 UTC (Türkiye saatiyle 05:15) otomatik çalışması planlanır. GitHub, zamanlanmış işlemleri geciktirebilir veya bazı durumlarda atlayabilir. Artifact saklama süresi 7 gündür.

## Kapsam ve sınırlamalar

- PostgreSQL veritabanını (erişimi olan şemalar dahil) özel formatta dışa aktarır; şifreli dosyayı GitHub Actions artifact olarak saklar.
- Supabase Storage alanındaki **fotoğraf ve video dosyalarını içermez**. Onlar için ayrıca ayrı bir depolama yedeği kurulmalıdır.
- Bu düzen Supabase'in yönetilen yedeği/PITR alternatifi değildir; GitHub hesabına erişim, doğru secret'lar ve periyodik geri yükleme testi gerektirir.
- Veritabanı şifresi, şifreleme parolası ve düz metin yedek hiçbir zaman depoya commit edilmemelidir.
- Geri yükleme veri kaybına neden olabileceği için yalnızca ayrı bir test veritabanında denenmelidir.
