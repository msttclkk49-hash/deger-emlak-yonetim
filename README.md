# DEĞER GAYRİMENKUL YÖNETİM

React + Vite + Supabase tabanlı emlak portföy ve müşteri yönetim uygulaması.

## Kurulum
1. `npm install`
2. `.env.example` dosyasını `.env` olarak kopyalayın.
3. Supabase Project URL ve Publishable key değerlerini `.env` içine girin.
4. `npm run dev`

## Güvenlik
- `.env` dosyasını GitHub'a yüklemeyin.
- Yalnızca `sb_publishable_...` anahtarı tarayıcıda kullanılabilir. `sb_secret_...` anahtarını asla paylaşmayın veya istemciye koymayın.
- Uygulama, Supabase tarafında tablolar ve RLS politikaları doğru kurulmadan canlı kullanıma alınmamalıdır.

## Mevcut ekranlar
- E-posta/şifre ile giriş
- Genel bakış
- Portföy ekleme, listeleme, düzenleme, silme
- Müşteri ekleme, listeleme, düzenleme, silme
- Mobil uyumlu arayüz
