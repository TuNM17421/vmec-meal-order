# Quy ước đặt tên URL

Đường dẫn và query đặt bằng tiếng Anh theo kiểu API Gateway:

- Đường dẫn chữ thường, kebab-case, danh từ; tài nguyên dạng tập hợp dùng số nhiều (`/rooms`, `/dishes`, `/accounts`).
- Màn nhân viên nằm dưới khu vực của vai trò: `/nurse`, `/room-service`, `/kitchen`, `/admin`. Trang người nhà nằm dưới `/rooms/{code}`.
- Route trả dữ liệu hoặc file (không phải trang) nằm dưới `/api/v1/...`. Ngoại lệ: `/rooms/{code}/changes` ở dưới trang phòng vì cookie phiên người nhà gắn theo đường dẫn `/rooms/{code}`.
- Tham số động: `[code]`, `[id]`.
- Query camelCase tiếng Anh. Giá trị trên giao diện (màn, bộ lọc, tab) cũng tiếng Anh; giá trị là mã trong DB giữ nguyên (`SANG/TRUA/TOI/NGAY`, vai trò, `NEW/SEEN/DONE`, nhóm nhật ký).
- Ngôn ngữ không nằm trên URL (cookie `ngon_ngu`, xem `src/proxy.ts`).

URL tiếng Việt cũ (QR đã dán phòng, link đã chia sẻ) được `src/proxy.ts` chuyển hướng 308 sang URL mới, đổi luôn tên và giá trị query. Bảng ánh xạ đầy đủ nằm trong `src/server/legacy-urls.ts`, có kiểm thử ở `tests/legacy-urls.test.ts`.

## Trang nhân viên

| Cũ | Mới |
|---|---|
| `/dang-nhap` | `/login` |
| `/doi-mat-khau` | `/account/password` |
| `/dieu-duong` | `/nurse` |
| `/dieu-duong/in-qr` | `/nurse/qr-codes` |
| `/pvp` | `/room-service` |
| `/pvp/di-buong` | `/room-service/rounds` |
| `/pvp/giao` | `/room-service/deliveries` |
| `/pvp/thu-khay` | `/room-service/tray-returns` |
| `/bep/dieu-phoi` | `/kitchen/board` |
| `/bep/dieu-phoi/in` | `/kitchen/board/print` |
| `/bep/cho-chon-lai` | `/kitchen/reselections` |
| `/bep/mon` | `/kitchen/dishes` |
| `/bep/thu-khay` | `/kitchen/tray-returns` |
| `/bep/thuc-don` | `/kitchen/menus` |
| `/bep/thuc-don/dang` | `/kitchen/menus/publish` |
| `/quan-tri` | `/admin` |
| `/quan-tri/tai-khoan` | `/admin/accounts` |
| `/quan-tri/phong` | `/admin/rooms` |
| `/quan-tri/phong/in` | `/admin/rooms/print` |
| `/quan-tri/cau-hinh` | `/admin/settings` |
| `/quan-tri/phan-hoi` | `/admin/feedback` |
| `/quan-tri/nhat-ky` | `/admin/activity-logs` |
| `/token-thiet-ke` | `/design-tokens` |

## Trang người nhà

| Cũ | Mới |
|---|---|
| `/phong/{ma}` | `/rooms/{code}` |
| `/phong/{ma}/chon` | `/rooms/{code}/order` |
| `/phong/{ma}/da-luu` | `/rooms/{code}/order/confirmation` |
| `/phong/{ma}/thuc-don` | `/rooms/{code}/menu` |
| `/phong/{ma}/huy` | `/rooms/{code}/cancellation` |
| `/phong/{ma}/danh-gia` | `/rooms/{code}/ratings` |
| `/phong/{ma}/gop-y` | `/rooms/{code}/feedback` |
| `/phong/{ma}/thay-doi` | `/rooms/{code}/changes` |

## API và file

| Cũ | Mới |
|---|---|
| `/api/thay-doi?s=` | `/api/v1/changes?scopes=` |
| `/anh-mon/{id}?w=` | `/api/v1/dish-photos/{id}?width=` |
| `/bep/thuc-don/mau?tuan=` | `/api/v1/menus/template?week=` |
| `/quan-tri/nhat-ky/xuat` | `/api/v1/activity-logs/export` |

## Query

| Cũ | Mới |
|---|---|
| `ngay`, `bua`, `tuan` | `date`, `meal`, `week` |
| `khoa`, `phong` | `departmentId`, `room` |
| `phieu`, `lan` | `orderId`, `admissionId` |
| `man`, `loc`, `tab` | `screen`, `filter`, `tab` |
| `tu`, `den`, `nguoi` | `from`, `to`, `user` |
| `vai`, `tt` | `role`, `status` |
| `ten`, `nhom`, `anh`, `the`, `sua` | `name`, `group`, `photo`, `tag`, `edit` |
| `moi`, `xong`, `xem` | `create`, `done`, `view` |
| `sua-khoa`, `sua-phong`, `khong-mo` | `editDepartment`, `editRoom`, `blocked` |
| `loai` | `type` (in phiếu bếp, góp ý người nhà), `track` (thực đơn tuần), `category` (nhật ký) |

| Giá trị cũ → mới | |
|---|---|
| `screen` | `nhan`→`admit`, `huy`→`discharge`, `che-do`→`diet`, `sua`→`edit`, `dat`→`order`, `ma`→`code`, `chuyen`→`transfer` |
| `filter` | `tat-ca`→`all`, `co-bn`→`occupied`, `tam-khoa`→`locked`, `da-khoa`→`disabled` |
| `tab` | `mon`→`cooking`, `chua-dat`→`unordered`, `kieng`→`diets`, `doi`→`changes`, `loi`→`bugs`, `khao-sat`→`surveys` |
| `type` | `phieu`→`tickets`, `khach`→`guests`, `loi`→`bug`, `khao-sat`→`survey` |
| khác | `track=o-cu`→`postpartum`, `photo=thieu`→`missing`, `tag=chua`→`none`, `create=khoa`→`department`, `edit=moi`→`new`, `view=khach`→`guest` |
