# PetApp — Тэжээвэр амьтны үйлчилгээний нэгдсэн веб программ

F.CSA350 хичээлийн төсөл. Баримт бичгийн 3.5 "Хэрэгжүүлэлт" хэсгийн код.

## Технологи
| Давхарга | Сонголт |
|---|---|
| Frontend | HTML, CSS, JavaScript (фреймворкгүй), Leaflet + OpenStreetMap (`frontend/vendor/` дотор хадгалсан) |
| Backend | Node.js + Express (REST API) |
| Өгөгдлийн сан | PostgreSQL |
| Аюулгүй байдал | JWT, bcrypt, RBAC (user/admin), helmet, rate limit, параметржүүлсэн SQL |
| Зураг, QR | multer + sharp (WebP болгон шахна), qrcode |

## Хавтасны бүтэц
```
petapp/
├── docker-compose.yml     PostgreSQL-ийг асаах
├── backend/
│   ├── db/schema.sql      Өгөгдлийн сангийн схем (Хавсралт В + нэмэлт)
│   ├── db/init.js         Схем үүсгэж, анхны өгөгдөл оруулах
│   └── src/
│       ├── server.js      Express сервер (API + frontend файлууд)
│       ├── db.js          PostgreSQL холболт
│       ├── middleware/    Нэвтрэлт, эрхийн шалгалт
│       ├── routes/        API маршрутууд (use case бүрээр)
│       └── utils/         Оролтын шалгалт, имэйл
└── frontend/              HTML хуудсууд, css/, js/
```

## Локал дээр ажиллуулах
Шаардлага: Node.js 18+, Docker (эсвэл суулгасан PostgreSQL).

```bash
# 1. Өгөгдлийн сан асаах
docker compose up -d

# 2. Backend
cd backend
npm install
cp .env.example .env      # Windows: copy .env.example .env
npm run db:init           # хүснэгт үүсгэж, туршилтын өгөгдөл оруулна
npm start
```
Хөтөч дээр http://localhost:4000 нээнэ.

> Docker-ийн PostgreSQL **5433** порт дээр ажиллана. Компьютер дээр тусдаа PostgreSQL суусан бол
> 5432 порт түүнд эзлэгдсэн байдаг тул зөрчил гарахгүйн тулд ингэсэн. Хуучин `.env`-д `5432`
> байвал `5433` болгож засна.

Туршилтын бүртгэл:
- Админ: `admin@petapp.mn` / `Admin12345`
- Хэрэглэгч: `user@petapp.mn` / `User12345`

Нууц үг сэргээх имэйл жинхэнээр илгээгдэхгүй, сервер ажиллаж буй терминал дээр холбоос нь хэвлэгдэнэ.

## Хэрэгжүүлсэн хэсэг
- [x] 0-р шат — UC-04: бүртгүүлэх (зөвшөөрөлтэй, талбар бүрийн шалгалт, нууц үг давтах, нууцлалын бодлого), нэвтрэх, 5 удаа алдвал түгжих, нууц үг сэргээх, профайл засах, нууц үг солих, зөвшөөрөл цуцлах, бүртгэл устгах, гарах
- [x] 1-р шат — UC-01, UC-06: зарын жагсаалт, шүүлт, хайлт, газрын зураг (ойролцоо бүсээр), дэлгэрэнгүй, нийтлэх/засах/устгах, зураг шахах, төлөв солих, хариу бичих, зохисгүй зар мэдээлэх, Facebook хуваалцах (Open Graph), QR кодтой A4 постер
- [x] 2-р шат — UC-05: амьтны профайл (зурагтай), вакцин/туулгын бүртгэл (дараагийн хугацааг дүрмээр автоматаар тооцно), QR кодтой дижитал карт (хэвлэх, нийтийн холбоос шинэчлэх), сануулга (систем доторх 🔔 + имэйл, нэг хугацаанд нэг л удаа), профайлаас алдсан зар нийтлэх
- [ ] 3-р шат — UC-02, UC-07: Үйлчилгээний газар, сэтгэгдэл
- [ ] 4-р шат — UC-03: Зөвлөгөө, нийтлэл
- [ ] 5-р шат — UC-08: Админ хэсэг

## API (0-р шат)
| Арга | Хаяг | Тайлбар | FR |
|---|---|---|---|
| POST | /api/auth/register | Бүртгүүлэх | FR-12 |
| POST | /api/auth/login | Нэвтрэх | FR-13 |
| POST | /api/auth/forgot-password | Сэргээх холбоос авах | FR-14 |
| POST | /api/auth/reset-password | Шинэ нууц үг | FR-14 |
| GET | /api/users/me | Өөрийн мэдээлэл | FR-15 |
| PUT | /api/users/me | Нэр, утас засах | FR-16 |
| PUT | /api/users/me/password | Нууц үг солих | FR-17 |
| PUT | /api/users/me/consent | Зөвшөөрөл өгөх/цуцлах | FR-18 |
| DELETE | /api/users/me | Бүртгэл устгах | FR-20 |

## API (1-р шат)
| Арга | Хаяг | Тайлбар | FR |
|---|---|---|---|
| GET | /api/listings?type=&species=&q=&status=&page= | Жагсаалт, шүүлт, хайлт | FR-02..05 |
| GET | /api/listings/:id | Дэлгэрэнгүй | FR-06 |
| GET | /api/listings/mine | Миний зарууд | FR-37 |
| POST | /api/listings | Зар нийтлэх (зурагтай) | FR-35, FR-36 |
| PUT | /api/listings/:id | Зар засах | FR-38 |
| PATCH | /api/listings/:id/status | Төлөв солих | FR-40 |
| DELETE | /api/listings/:id | Зар устгах | FR-39 |
| GET | /api/listings/:id/qr | QR код (PNG) | FR-41 |
| GET/POST | /api/listings/:id/replies | Зарын хариу | FR-42 |
| POST | /api/reports | Зохисгүй зар/сэтгэгдэл мэдээлэх | FR-43, FR-46 |
| GET | /listing/:id | Open Graph мета тагтай хуваалцах хуудас | FR-41 |

## API (2-р шат)
| Арга | Хаяг | Тайлбар | UC |
|---|---|---|---|
| GET | /api/pets | Миний амьтад (хамгийн ойрын хугацаатай) | UC-05.1 |
| POST | /api/pets | Амьтан нэмэх (зурагтай) | UC-05.1 |
| GET | /api/pets/:id | Профайл + вакцин/туулгын бүх бүртгэл | UC-05.1 |
| PUT | /api/pets/:id | Амьтан засах | UC-05.1 |
| DELETE | /api/pets/:id | Амьтан устгах (бүртгэл, сануулга хамт устна) | UC-05.1 |
| GET | /api/vaccine-rules | Вакцин, туулгын дүрэм (давтамж) | UC-05.2 |
| GET/POST | /api/pets/:id/records | Бүртгэлийн жагсаалт / нэмэх | UC-05.2 |
| PUT/DELETE | /api/pets/:id/records/:recordId | Бүртгэл засах / устгах | UC-05.2 |
| GET | /api/pets/card/:token | Нийтийн дижитал карт (нэвтрэхгүй) | UC-05.3 |
| GET | /api/pets/card/:token/qr | Картын QR код (PNG) | UC-05.3 |
| POST | /api/pets/:id/card-token | Картын холбоосыг шинэчлэх (хуучин QR хүчингүй) | UC-05.3 |
| GET | /api/reminders | Систем доторх сануулгууд | UC-05.4 |
| GET | /api/reminders/unread-count | Уншаагүй тоо (цэсний 🔔) | UC-05.4 |
| GET | /api/reminders/upcoming?days=30 | Ойрын N хоногт хийлгэх | UC-05.4 |
| PATCH | /api/reminders/:id/read | Уншсан болгох | UC-05.4 |
| POST | /api/reminders/read-all | Бүгдийг уншсан болгох | UC-05.4 |
| POST | /api/reminders/run | Сануулгыг гараар шалгах (зөвхөн админ, туршилтад) | UC-05.4 |

Сануулга хэрхэн ажилладаг вэ:
- `src/jobs/reminders.js` сервер асахад нэг удаа, дараа нь `REMINDER_CHECK_MINUTES` (анхдагч 60) минут тутам ажиллана.
- Вакцин/туулга тус бүрийн **хамгийн сүүлийн** бүртгэлийг (`current_health_records` view) харж, хугацаа нь `REMINDER_DAYS_BEFORE` (анхдагч 3) хоногийн дотор болсон эсвэл хэтэрсэн бол систем доторх мэдэгдэл + имэйл үүсгэнэ.
- `reminders` хүснэгтийн `UNIQUE (record_id, due_date, channel)` нь давхар сануулга явуулахаас сэргийлнэ.
- Вакцинаа хийлгээд шинэ бүртгэл нэмэхэд хуучин сануулга автоматаар "уншсан" болно.
- Туршилтын өгөгдөлд "Бобо" нохой бий: галзуугийн вакцин 3 хоногийн дараа, дотрын туулга 10 хоног хэтэрсэн тул сервер асахад сануулга шууд гарна.

> Схем өөрчлөгдсөн тул 2-р шатанд шилжихдээ `npm run db:init`-ийг дахин ажиллуулна (бүх өгөгдлийг устгаж дахин үүсгэнэ).

## Баримт бичигтэй зөрүү (баримтаа шинэчлэх)
- Frontend: Next.js биш, энгийн HTML/CSS/JavaScript (1.4.1, 1.4.5, 3.1.2 хэсгүүдийг засна).
- Схемд нэмсэн: `users.phone`, `users.created_at`, `listings.lat/lng`, `password_resets` хүснэгт.
- 2-р шатанд нэмсэн: `pets.color`, `pets.notes`, `pets.card_token`, `pets.created_at`, `reminders.read_at`, `current_health_records` view.
- Push notification-ыг систем доторх мэдэгдэл + имэйлээр орлуулсан.
