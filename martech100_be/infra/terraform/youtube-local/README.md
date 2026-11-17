# Terraform cho YouTube trên Google Cloud

Terraform quản lý việc bật YouTube Data API và YouTube Analytics API trên Google Cloud project đã có. Hướng dẫn dưới đây dành cho cấu hình và kiểm tra môi trường local.

## Phạm vi hiện tại

| Phần | Terraform hiện làm gì? |
| --- | --- |
| Google Cloud project | Dùng **project đã có** từ `project_id`; không tạo project mới. |
| YouTube Data API (`youtube.googleapis.com`) | Bật và theo dõi trạng thái API trên project. |
| YouTube Analytics API (`youtubeanalytics.googleapis.com`) | Bật và theo dõi trạng thái API trên project. |
| URL OAuth local | Chỉ **in ra gợi ý** qua `outputs.tf`; không đăng ký URL với Google. |
| OAuth Web client, consent screen, test users, Client ID/secret | **Không tự tạo hoặc sửa**. Cần cấu hình trong Google Auth Platform và trên host. |
| Frontend/backend, domain, HTTPS, database | **Không triển khai**. Cần quy trình triển khai riêng. |

## Các file trong thư mục

- `main.tf`: khai báo Google provider và hai API cần bật.
- `variables.tf`: nhận `project_id`; `frontend_port` chỉ dùng cho output và kiểm tra **local**.
- `outputs.tf`: in tên API và URL **localhost** để tham khảo. Hai output URL không cập nhật OAuth Web client.
- `versions.tf`, `.terraform.lock.hcl`: yêu cầu phiên bản Terraform/provider và khóa bản provider đã chọn.
- `terraform.tfvars.example`: ví dụ giá trị đầu vào; sao chép thành `terraform.tfvars` trên máy của bạn.
- `setup.ps1`: kiểm tra cấu hình **localhost** rồi tùy chọn chạy `init`, `validate`, `plan`, `apply`.
- `.gitignore`: ngăn đưa state, `terraform.tfvars`, `.terraform/` và plan vào Git.

## Chạy trên máy Windows (local)

1. Cài Terraform và Google Cloud CLI. Dùng tài khoản có quyền quản lý API của project; chạy `gcloud auth application-default login` để Terraform dùng Application Default Credentials. Chọn đúng project bằng `gcloud config set project <project-id>`.
2. Trong thư mục này, sao chép `terraform.tfvars.example` thành `terraform.tfvars`. Điền `project_id` của project **đã có** và `frontend_port` FE đang nghe. Ví dụ FE chạy cổng `3000` thì dùng `frontend_port = 3000`. Không đặt Client Secret trong Terraform.
3. Điền `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` và `YOUTUBE_OAUTH_RESULT_REDIRECT_URI` vào `.env` của BE. Với local, callback có dạng `http://localhost:4000/api/v1/youtube/oauth/callback`; cổng `4000` và `api/v1` phải khớp `PORT` và `API_PREFIX` thực tế.
4. Mở PowerShell tại `martech100_be/infra/terraform/youtube-local` và chạy lần lượt:

```powershell
# Chỉ kiểm tra file .env, URL/cổng local; không gọi Terraform hoặc thay đổi Cloud.
.\setup.ps1 -CheckOnly

# Chạy init, validate, plan để xem trước; chưa thay đổi Cloud.
.\setup.ps1

# Chỉ chạy khi đã xem plan và muốn áp dụng; Terraform sẽ hỏi nhập yes.
.\setup.ps1 -Apply
```

Nếu `terraform.exe` chưa nằm trong PATH, thêm `-TerraformExe "C:\duong-dan\terraform.exe"` vào lệnh. Nếu PowerShell chặn script, có thể chạy `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\setup.ps1 -CheckOnly` (đổi tùy chọn cuối thành `-Apply` khi thực sự muốn áp dụng).

`setup.ps1` kiểm tra project, biến OAuth và URL local; nếu có `gcloud` trong PATH, nó cũng đối chiếu project/API. Script **không sửa `.env`**, không in Client Secret và không tự động tạo OAuth Web client. Cảnh báo FE chưa nghe cổng chỉ có nghĩa là cần chạy FE trước khi thử luồng đăng nhập.

## Các bước OAuth vẫn phải làm thủ công

1. Trong Google Auth Platform của **đúng project**, cấu hình ứng dụng OAuth và tạo/giữ OAuth Client loại **Web application**. Thêm `GOOGLE_REDIRECT_URI` của BE vào **Authorized redirect URIs**, khớp chính xác cả giao thức, domain, cổng và đường dẫn.
2. Nếu ứng dụng đang ở chế độ Testing, thêm tài khoản Google cần kết nối vào Test users. Điền Client ID/secret vào cấu hình BE, không đưa secret lên Git.
3. Chủ kênh tự chọn tài khoản Google và đồng ý cấp quyền. Nếu Google yêu cầu xác minh ứng dụng để sử dụng rộng rãi, việc nộp/xét duyệt vẫn là bước riêng.

`YOUTUBE_API_KEY` là tùy chọn cho việc truy vấn dữ liệu công khai khi chưa có OAuth; không phải điều kiện để luồng OAuth hoạt động.

## Khi chuyển sang domain thật

**Không sửa `frontend_port` để biểu diễn domain.** Biến này và `setup.ps1` hiện chỉ dành cho localhost; các output `local_*` trong `outputs.tf` cũng vẫn là URL localhost. Dùng cùng Google Cloud project và hai API đã bật, rồi cấu hình môi trường triển khai:

| Nơi cấu hình | Ví dụ giá trị cho production |
| --- | --- |
| BE `GOOGLE_REDIRECT_URI` | `https://api.example.com/api/v1/youtube/oauth/callback` |
| BE `YOUTUBE_OAUTH_RESULT_REDIRECT_URI` | `https://app.example.com/workspace/youtube` |
| BE `CORS_ALLOWED_ORIGINS` | `https://app.example.com` |
| FE `BACKEND_API_URL` / `NEXT_PUBLIC_API_BASE_URL` | URL BE thật theo cấu hình triển khai FE. |
| Google OAuth Web client → Authorized redirect URIs | **Đúng bằng** BE `GOOGLE_REDIRECT_URI` ở trên. |

Thay `example.com` bằng domain thực tế, giữ `API_PREFIX` và đường dẫn callback khớp với BE. Khởi động/triển khai lại FE và BE sau khi đổi biến môi trường, sau đó thử kết nối YouTube. `setup.ps1 -CheckOnly` hiện sẽ báo lỗi với URL production vì nó **cố ý chỉ kiểm tra localhost**; đừng dùng kết quả đó để kết luận cấu hình host thật sai. Nếu muốn Terraform quản lý thêm tài nguyên triển khai sau này, cần thiết kế cấu hình production riêng và xem `plan` trước khi `apply`.

## Git, state và làm việc nhóm

- **Theo dõi trong Git:** các file `.tf`, `setup.ps1`, `README.md`, `terraform.tfvars.example`, `.gitignore`, `.terraform.lock.hcl`.
- **Giữ ngoài Git:** `terraform.tfvars`, `terraform.tfstate`, bản sao lưu state, `.terraform/`, file plan, BE/FE `.env`, Client Secret, token. Kiểm tra lại `git status` và danh sách file staged trước khi commit.
- `terraform.tfstate` là dữ liệu Terraform dùng để nhận biết tài nguyên đã quản lý. Nó có thể chứa dữ liệu nhạy cảm. **Đừng tự sửa/xóa** state. Nếu nhiều người hoặc CI cùng chạy Terraform, cần thống nhất nơi lưu state dùng chung và quyền truy cập trước; chỉ chia sẻ mã `.tf` qua Git **không** tự chia sẻ state.
- Không chạy `terraform destroy` đối với project đang dùng nếu chưa đánh giá tác động. Luôn đọc `terraform plan` trước khi đồng ý `apply`.
