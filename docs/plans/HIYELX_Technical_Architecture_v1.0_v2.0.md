# HIYELX Kapsamlı Teknik Mimari, Modül ve Faz Dokümanı (v1.0 – v2.0)

* **Sürüm ve Kapsam:** Mevcut kod tabanı `ulasusakli/hiyelx` (`v0.2.0a1`, Apache-2.0, Python >= 3.12) temel alınarak; **v1.0 Simülasyon-Öncelikli Robot Geliştirme Ortamı (RDE)**, **v1.1 Donanım/Deploy** ve **v2.0 Seed (Bulut, Veri ve ML)** yol haritasını kapsar.
* **Tarih:** 25 Kasım 2026
* **Durum:** Yetkili Ürün ve Mühendislik Yol Haritası

---

## 1. Yönetici Özeti ve Stratejik Konumlandırma

HIYELX, yerel-öncelikli (local-first), deterministik ve denetlenebilir bir robot geliştirme ve çalışma zamanı (runtime) platformudur. Mevcut `0.2.0a1` Alpha sürümünde çekirdek yaşam döngüsü (`runtime` RTO-1–RTO-4), salt-okunur yerel gözlem katmanı (`studio`), simülasyon önizleme altyapısı (`simulation` SIM-P0–SIM-P3) ve çekirdek düzenlemesi gerektirmeyen sürücü SDK'sı (`HCA-SDK-5`) tamamlanmıştır.

Pre-Seed aşamasında odağı dağıtmamak için ürün stratejisi üç net aşamaya ayrılmıştır:

* **v1.0 (Aralık 2026 – Mart 2027, 16 Hafta):** Fiziksel donanım ön kontrolü, deploy ve bulut/ML katmanları kapsam dışı bırakılarak; profesyonel Proje Oluşturma Sihirbazı, yalnızca simülasyon bileşenlerini içeren Komponent & Topoloji Konfigürasyonu, HIYELX markalı Kinematik & Hareket Planlama ve 3D Studio Simülasyon/Doğrulama deneyimi kusursuzlaştırılır.
* **v1.1 (Nisan – Mayıs 2027, 8 Hafta):** Fiziksel donanım kabulü (`HCA-HW-0`: Dynamixel XL430, STM32F4 Nucleo + MG995/MG996R köprüsü, `python-can`/`pyserial`), `hardware preflight` ve `hiyelx deploy` hattı tamamlanarak Sim-to-Real kanıtı elde edilir ve kurumsal Pre-Seed ($1.0M–$1.5M) turuna çıkılır.
* **v2.0 (2027 H2, Seed Sonrası):** C++/Rust sert gerçek zamanlı kontrol köprüsü, dağıtık iletişim (`rpc v1`), bulut veri senkronizasyonu, filo yönetimi ve ML eğitim/dağıtım boru hattı devreye alınır.

### 1.1 HIYELX 10 Mühendislik ve Mimari İlkesi

1. Özelliklerden önce kararlı soyutlama (*Stable abstraction before features*).
2. Konfigürasyon topolojidir (*Config is topology*).
3. Operasyonel olan her şey gözlemlenebilir (*Everything operational is observable*).
4. Bağımlılık sırası önemlidir (*Dependency order matters*).
5. Simülasyon birinci sınıf bir backend'dir (*Simulation is a first-class backend*).
6. Güvenlik sınırları açıktır (*Safety boundaries are explicit*).
7. Python yollarını başka bir dilde yeniden yazmadan önce ölç (*Measure before rewriting Python paths in another language*).
8. Önce yerel, buluta hazır (*Local-first, cloud-ready*).
9. Genişletilebilirlik çekirdek düzenlemesi gerektirmemelidir (*Extensibility must not require core edits*).
10. Her sürüm kanıtlanabilir bir yetenekle kapanır (*Every release closes with a demonstrable capability*).

---

## 2. Sistem Mimarisi ve Marka Soyutlama Katmanı

HIYELX'in temel ürün farkı, alt seviyedeki açık kaynak robotik ve fizik motorlarını (Pinocchio, Pink, SciPy, MuJoCo, PyBullet) kullanıcıya ham ve karmaşık API'lerle göstermemesidir. Bunun yerine tüm motorlar değiştirilebilir adaptörler olarak gizlenir ve kullanıcıya yalnızca HIYELX'in kendi kavramsal modeli ile okunabilir API'si sunulur.

### 2.1 Üç Katmanlı Mimari Yapı

* **Katman 1 — HIYELX Studio (Kullanıcı Arayüzü ve RDE):** `studio-app/` (TypeScript/pnpm RDE workbench) ve `src/hiyelx/studio/` (`StudioHost` loopback sunucusu). Proje Sihirbazı, Topoloji Editörü, Kinematik & Hareket Laboratuvarı ve 3D Simülasyon/Replay sahnesini barındırır.
* **Katman 2 — HIYELX Branded Core & SDK (Tek Kullanıcı API'si):** `hiyelx.project`, `hiyelx.kinematics`, `hiyelx.motion`, `hiyelx.simulation`, `hiyelx.runtime`, `hiyelx.sdk`. Tüm modüller ortak standart veri tipleri üzerinden konuşur: `Pose`, `JointTarget`, `Trajectory`, `SimulationPreviewSnapshot`, `RuntimeOperationsSnapshot`, `TelemetryFrame`, `RuntimeEvent`.
* **Katman 3 — Dahili Çözümleyiciler ve Adaptörler (Kullanıcıdan Gizli):** Kinematik ve ters kinematik için Pinocchio ve Pink, yörünge üretimi için SciPy/trapez-minimum-jerk motorları, fizik simülasyonu için MuJoCo ve PyBullet, süreç kontrolü için Unix soketi (`control.sock`) ve SQLite WAL (`history.sqlite3`).

### 2.2 Marka Soyutlama Eşleme Tablosu

| Dahili Motor / Kütüphane | HIYELX Markalı Modül | Müşteriye Sunulan Basitleştirilmiş Deneyim |
|---|---|---|
| Pinocchio + Pink | `hiyelx.kinematics` (HIYELX Solver) | Matris/QP kurulumu gizlidir; `robot.solve_ik(pose, avoid_collision=True)` ve Studio'da anlık erişilebilirlik göstergesi sunulur. |
| SciPy / Toppra / Profil Üretici | `hiyelx.motion` (HIYELX Motion Planner) | `robot.plan_path(waypoints, profile="smooth", max_speed=0.6)` çağrısı ile 20 ms (50 Hz) yörünge üretimi ve hız/ivme/sarsıntı grafikleri. |
| MuJoCo / PyBullet | `hiyelx.simulation` (HIYELX Sim Engine) | MJCF/URDF detayları gizlidir; tek tıkla Hızlı Kinematik veya Tam Fizik simülasyon modu seçilir. |
| Pydantic v2 + Kahn + SQLite | `hiyelx.project` & `hiyelx.runtime` | Görsel topoloji doğrudan geçerli `hiyelx.yaml` üretir; başlatma sırası, rollback ve olay geçmişi otomatik yönetilir. |

---

## 3. Tüm Modüllerin Detaylı Teknik Spesifikasyonu

### 3.1 `hiyelx.runtime` — Deterministik Yaşam Döngüsü ve Süreç Kontrolü *(Mevcut, RTO-1–4 Tamamlandı)*

Kaynak dizin: `src/hiyelx/runtime`. Tek bir yerel robot çalışma zamanı sürecini deterministik, güvenli ve denetlenebilir biçimde yönetir.

* **`planning.py`:** `plan_startup(config)` fonksiyonu konfigürasyondaki bileşen bağımlılıklarını doğrular; `SelfDependencyError`, `MissingDependencyError`, `DuplicateDependencyError` ve `DependencyCycleError` hatalarını yakalar. Min-heap tabanlı Kahn topolojik sıralamasıyla sözlüksel olarak en küçük, deterministik başlatma sırasını (`tuple[ResourceIdentity, ...]`) üretir.
* **`manager.py` & `state.py`:** Tek kullanımlık `RuntimeManager`, `NEW -> STARTING -> RUNNING -> STOPPING -> STOPPED / FAILED` durum makinesini işletir. `start()` sırasında bir kaynak hata verirse `_rollback(started)` o ana kadar açılan kaynakları geri alır, `RUNTIME_FAILED` olayı yayımlar ve `RuntimeStartupError` fırlatır. `shutdown()` tüm aktif kaynakları ters başlatma sırasıyla kapatır ve hataları `ShutdownFailure` olarak toplar. `safe_stop()` tetikleyen hatayı koruyarak aktif motor/aktüatörleri (`Motor` veya `ComponentCategory.ACTUATOR`) ters sırayla tek seferlik güvenli durdurmaya alır.
* **`operations.py` & `events.py`:** `RuntimeOperations` cephesi `RuntimeManager` ve `LocalEventRecorder` bileşenlerini sarar; `snapshot()` ile değişmez (`frozen`) `RuntimeOperationsSnapshot` döndürür. Olay türleri (`RUNTIME_START`, `RESOURCE_START`, `STARTUP_ROLLBACK`, `RUNTIME_RUNNING`, `RUNTIME_SHUTDOWN`, `RESOURCE_SHUTDOWN`, `RUNTIME_SAFE_STOP`, `RUNTIME_FAILED`, `RUNTIME_STOPPED`) ve sonuçları (`REQUESTED`, `ATTEMPTED`, `SUCCEEDED`, `FAILED`, `COMPLETED`) standartlaştırılmıştır.
* **`control.py`:** Ön planda çalışan yerel süreci `darwin` ve `linux` platformlarında kullanıcıya özel Unix soketi (`control.sock`, `PROTOCOL_VERSION = 1`, `MAX_MESSAGE_BYTES = 8192`), `owner.lock` ve `manifest.json` üzerinden yönetir. TCP portu dinlemez, bulut kontrol düzlemi gerektirmez. CLI: `hiyelx runtime start/status/preview/stop --session <isim>`.
* **`history.py` & `errors.py`:** Geçici kontrol durumundan ayrı olarak çalışma geçmişini ve olayları SQLite WAL (`history.sqlite3`, `history.lock`, `SCHEMA_VERSION = 1`, `HIYELX_RUNTIME_HISTORY_DIR`) üzerinde saklar; dizin/dosya sahiplik izinlerini (`UnsafeHistoryPathError`) doğrular. CLI: `runs list`, `runs show`, `events --run`, `runs prune --keep`.

### 3.2 `hiyelx.studio` & `studio-app` — Robot Geliştirme Ortamı (RDE) ve Salt-Okunur Gözlem

Kaynak dizin: `src/hiyelx/studio`, statik varlıklar (`studio/`) ve TypeScript/pnpm çalışma alanı (`studio-app/`).

* **Mevcut Çekirdek (`application.py`, `host.py`, `launcher.py`, `telemetry.py`):**
  * `application.py`: `list_sessions()`, `get_preview(session)` ve `get_runtime_info()` ile temizlenmiş salt-okunur erişim sağlar (`StudioErrorCode`).
  * `host.py`: Yalnızca `127.0.0.1` loopback üzerinde, yalnızca `GET`/`HEAD` istekleriyle çalışır. Tüm `/api/v1/*` uç noktaları (`/meta`, `/runtime/info`, `/sessions`, `/sessions/<id>/preview`, `/sessions/<id>/stream`) `/live#capability=...` parçasından gelen `X-HIYELX-Studio-Capability` başlığını sabit zamanlı doğrular ve katı CSP (`default-src 'self'`, `frame-ancestors 'none'`) uygular.
  * `launcher.py`: Statik varlıkları `0o700`/`0o600` izinli geçici dizine çıkarır ve tarayıcıda başlatır (`hiyelx studio`).
  * `telemetry.py`: SSE telemetri akışı için 256 çerçevelik halka tamponu, 2.0 Hz (v1.0 3D akışında 15–30 Hz yapılandırılabilir) örnekleme, `FaultDiagnosis` taksonomisi ve `StructuredLogRecord` sağlar.
* **v1.0 Studio 4 Profesyonel Çalışma Ekranı (`studio-app/`):**
  1. **Proje Oluşturma Sihirbazı:** 3 adımda şablon seçimi (`4-dof-arm`, `6-dof-arm`, `diff-drive`, `gimbal`, `blank`), fizik motoru seçimi (`kinematic`, `mujoco`, `pybullet`) ve otomatik proje üretimi.
  2. **Komponent & Topoloji Editörü (Simülasyon-Öncelikli):** Sürükle-bırak simülasyon bileşen kataloğu, çift yönlü Görsel <-> `hiyelx.yaml` senkronizasyonu, canlı `planning.py` bağımlılık/limit doğrulaması.
  3. **Kinematik & Hareket Laboratuvarı:** 3D Gizmo ile sürükle-çöz IK, erişilebilirlik ve öz-çarpışma vurgusu, eklem hız/ivme/sarsıntı grafikleri, Teach & Jog ile waypoint kaydı ve Python kod üretimi.
  4. **Canlı Simülasyon & Doğrulama Sahnesi:** 3D robot sahnesi, `TelemetryFrame` grafikleri, Fault Injection (aşırı tork, gecikme, sensör kopması) test butonları, `history.sqlite3` zaman çubuğu tekrar oynatıcı (Replay) ve salt-okunur operasyon kilidi + `safe_stop()` tetikleyicisi.

### 3.3 `hiyelx.project` ve `hiyelx.config` — Proje Şablonları ve Topoloji Şeması

Kaynak dizin: `src/hiyelx/config` (`v2/` dahil) ve `src/hiyelx/project`.

* Pydantic tabanlı v1 ve v2 YAML/JSON konfigürasyon doğrulaması (`hiyelx validate-config`).
* **v1.0 genişlemesi:** `hiyelx init <ad> --template <şablon>` komutu; `hiyelx.yaml` (topoloji ve simülasyon bileşenleri), `models/robot.urdf`, `programs/main.py` ve `tests/test_motion.py` dosyalarını üretir. `backend: sim | hardware` alanı sayesinde v1.1'de aynı dosya gerçek donanıma geçer.

### 3.4 `hiyelx.simulation` & `hiyelx.presets.sim` — Simülasyon Motoru ve Bileşen Kataloğu *(v1.0 Çekirdeği)*

Kaynak dizin: `src/hiyelx/simulation` (`motor.py`, `preview.py`, `registration.py`) ve `src/hiyelx/presets/sim`.

* **Mevcut Durum:** Deterministik `SIMULATED_MOTOR_MODEL` ve `SimulationPreviewSnapshot` (SIM-P0–SIM-P3).
* **v1.0 Geliştirmeleri:**
  * Soyut `SimulationBackend` sözleşmesi (`step(dt)`, `read_state()`, `write_command()`, `reset()`).
  * Opsiyonel fizik adaptörleri (`pyproject.toml` extras): `hiyelx[mujoco]` (MuJoCo) ve `hiyelx[pybullet]` (PyBullet).
  * Yerleşik Simülasyon Komponent Kataloğu (`hiyelx.presets.sim`): `SimServo` (`MG995` / `XL430` profilli), `SimBLDC`, `SimGripper`, `SimIMU`, `SimEncoder`, `SimRangeSensor`.
  * Hata Enjeksiyonu (Fault Injection): Yapay gecikme, paket kaybı, tork doyumu ve sensör kopması senaryolarıyla `rollback` ve `safe_stop()` doğrulaması.

### 3.5 `hiyelx.kinematics` ve `hiyelx.motion` — Markalı Kinematik ve Hareket Planlama *(v1.0 Yeni Modüller)*

* **`hiyelx.kinematics` (HIYELX Solver):** Arka planda Pinocchio (ileri kinematik, Jacobian, dinamik) ve Pink (kısıtlı ters kinematik) kullanır; alternatif olarak Robotics Toolbox for Python uyumlu arayüz sunar. Kullanıcıya yalnızca `solve_fk(q)`, `solve_ik(pose, limits, avoid_collision)` ve `check_reachability(pose)` metotlarını açar.
* **`hiyelx.motion` (HIYELX Motion Planner):** Hedef eklem açılarını veya kartezyen waypoint listesini trapez hız veya minimum-jerk profilleriyle 20 ms'lik (50 Hz) deterministik adımlara böler; maksimum açısal hız, ivme ve tork limitlerini zorunlu kılar. Üretilen `Trajectory` nesnesi hem Studio grafiklerinde önizlenir hem `RuntimeManager` üzerinden simülasyona/donanıma akar.

### 3.6 Destekleyici Çekirdek Modüller

* `core`, `components`, `resources`, `models`, `manifests`, `acceptance`: `ComponentRegistry`, bileşen kategorileri, kaynak kimlikleri (`ResourceIdentity`), sürüm manifestoları ve yazılım/runtime kabul test altyapısı.
* `sdk` ve `drivers` (`HCA-SDK-5`): Çekirdeği değiştirmeden harici sürücü kaydetme (`register_motor_driver`) ve şablon üretme (`hiyelx scaffold motor-driver`).
* `rpc` (`proto/hiyelx/v1`): İlerideki dağıtık çoklu süreç ve uzak gözlem/kontrol için Protobuf/gRPC sözleşme iskeleti.
* `cli.py`: `hiyelx` giriş noktası (`init`, `validate-config`, `run`, `demo sim-motor`, `scaffold motor-driver`, `hardware preflight`, `studio`, `runtime start/status/preview/stop/events/runs`, v1.1 `deploy`).

### 3.7 v1.1 Donanım ve Deploy Modülleri (`HCA-HW-0` ve `hiyelx.deploy`)

* **Referans Fiziksel Sürücüler:** Dynamixel SDK ile XL430-W250 referans sürücüsü; ayrıca STM32F4 Nucleo + MG995/MG996R servo (50 Hz PWM, 1.0–2.0 ms / 500–2500 us, harici 5–6V güç izolasyonu ve 200 ms MCU donanım watchdog'u) köprü sürücüsü.
* **Ortak Bus Katmanı:** Linux SocketCAN ve macOS `slcan` için `python-can` (`hiyelx[can]`) ve UART/RS-485 için `pyserial` (`hiyelx[serial]`).
* **`hardware preflight` ve `hiyelx deploy`:** Seri/CAN port, baudrate, ping ve sıfır noktası (offset) kalibrasyon doğrulaması; ardından `hiyelx deploy --target user@host` ile kilitli `uv.lock`/wheel paketinin hedef Linux cihaza `systemd` servisi olarak aktarımı ve isteğe bağlı STM32 firmware güncellemesi.

---

## 4. Tüm Fazların Detaylı Uygulama Planı (Aralık 2026 – 2027 H2)

Proje planı toplam 24 haftalık 6 aktif uygulama fazı (12 sprint) ve Seed sonrası Faz 7 (v2.0) olarak yapılandırılmıştır.

| Faz ve Dönem | Ana Hedef | Temel Modüller ve Çıktılar | Kabul Kriteri (Definition of Done) |
|---|---|---|---|
| **Faz 1** (Hafta 1–4, Aralık 2026) | Proje Sihirbazı ve Simülasyon Bileşen Kataloğu | `hiyelx.project`, `hiyelx.presets.sim` (`SimServo`, `SimBLDC`, `SimGripper`, `SimIMU`, `SimEncoder`, `SimRangeSensor`), Studio Proje Sihirbazı ve Topoloji Editörü v1 | 3 adımda çalışan proje üretilir; döngüsel bağımlılık ve limit hataları kaydedilmeden yakalanır. |
| **Faz 2** (Hafta 5–8, Ocak 2027) | Markalı Kinematik ve Hareket Planlama | `hiyelx.kinematics` (Pinocchio+Pink adaptörü), `hiyelx.motion` (20 ms trapez/min-jerk), Studio 3D Gizmo ve Teach & Jog | 4-DOF/6-DOF kollarda IK < 5 ms'de çözülür; çarpışma/limit ihlali yörünge başlamadan engellenir. |
| **Faz 3** (Hafta 9–12, Şubat 2027) | Fizik Simülasyonu ve Canlı 3D Studio Sahnesi | `SimulationBackend`, `hiyelx[mujoco]`, `hiyelx[pybullet]`, 3D Viewport, SSE telemetri grafikleri, Fault Injection | Aynı `hiyelx.yaml` hızlı kinematik ve MuJoCo modunda koşar; hata enjeksiyonu `safe_stop()` tetikler. |
| **Faz 4** (Hafta 13–16, Mart 2027) | Tekrar Oynatma (Replay) ve v1.0 Public Release | `history.sqlite3` Replay zaman çubuğu, macOS/Linux CI sertleştirme, interaktif dokümantasyon, `v1.0.0` paket çıkışı | Linux + macOS CI %100 yeşil; yeni bir geliştirici 10 dakika içinde ilk simülasyon görevini tamamlar. |
| **Faz 5** (Hafta 17–20, Nisan 2027) | Fiziksel Donanım Kabulü (`HCA-HW-0`) | Dynamixel XL430 sürücüsü, STM32F4 Nucleo + MG995 köprüsü, `python-can`/`pyserial`, `hardware preflight`, sanal `pty`/`vcan` HIL testleri | Simülasyonda doğrulanan görev, yalnızca `backend: hardware` değişikliğiyle gerçek motorda güvenle çalışır. |
| **Faz 6** (Hafta 21–24, Mayıs 2027) | Deploy Hattı ve Kurumsal Pre-Seed Kapanışı | `hiyelx deploy` (SSH, `uv.lock`, `systemd`), MCU flash entegrasyonu, 3 tasarım ortağı (design partner) pilotu ve yatırımcı veri odası | Tek komutla hedef Linux cihaza deploy yapılır; 3 pilot ekip çalışan demo ve niyet mektubu (LOI) sunar. |
| **Faz 7+ / v2.0** (2027 H2, Seed Sonrası) | Gerçek Zamanlı Kontrol, Filo ve Bulut/ML | C++/Rust (< 1 ms) servo köprüsü, `rpc v1` dağıtık düğümler, çevrimdışı-sonrası bulut veri senkronizasyonu, imzalı OTA ve ML boru hattı | Çoklu robot filosunda güvenli OTA, merkezi telemetri ve eğitim veri seti akışı üretime alınır. |

### 4.1 Faz Bazlı Sprint Kırılımı (v1.0 – v1.1)

* **Sprint 1–2 (Faz 1):** `hiyelx init` CLI ve şablon motoru; `config/v2` simülasyon preset şeması; Studio Proje Sihirbazı ve çift yönlü Görsel <-> YAML Topoloji Editörü.
* **Sprint 3–4 (Faz 2):** `hiyelx.kinematics` (Pinocchio/Pink) ve `hiyelx.motion` (50 Hz yörünge planlayıcı); Studio Kinematik Laboratuvarı (3D Gizmo, Teach & Jog, hız/ivme grafikleri).
* **Sprint 5–6 (Faz 3):** `SimulationBackend` arayüzü, `hiyelx[mujoco]` ve `hiyelx[pybullet]` adaptörleri; Studio 3D canlı sahne, SSE telemetri optimizasyonu (15–30 Hz) ve Fault Injection paneli.
* **Sprint 7–8 (Faz 4):** `history.sqlite3` Replay oynatıcı; `macos-runtime-portability` ve Linux E2E testlerinin stabilizasyonu; hızlı başlangıç kılavuzu ve `v1.0.0` lansmanı.
* **Sprint 9–10 (Faz 5):** XL430-W250 referans sürücüsü, STM32F4 Nucleo PWM + 200 ms watchdog köprü firmware'i, `python-can`/`pyserial` bus katmanı ve `hardware preflight` saha kanıtı.
* **Sprint 11–12 (Faz 6):** `hiyelx deploy` paketleme/servis kurulumu, 3 tasarım ortağı entegrasyonu, Sim-to-Real vaka videoları ve Pre-Seed tur kapanışı.

---

## 5. Pazar Konumlandırması, Yatırım ve Risk Planı

### 5.1 HIYELX vs. Viam Karşılaştırması

| Boyut | HIYELX (v1.0 – v1.1) | Viam (RDK + Viam Cloud) |
|---|---|---|
| **Çekirdek Mimari** | Python (>=3.12) + TypeScript Studio; tek yerel süreç, Unix soket, SQLite WAL | Go (`viam-server`) + Rust (`micro-rdk`); gRPC/WebRTC, çoklu dil SDK |
| **Yaşam Döngüsü ve Güvenlik** | Kahn topolojik sıra, `_rollback`, `safe_stop()`, değişmez snapshot, salt-okunur Studio | Modüler yeniden yapılandırma, çevrimdışı çalışma |
| **Geliştirme ve Simülasyon** | Dahili markalı 3D Studio, Kinematik/Hareket Laboratuvarı ve MuJoCo/PyBullet adaptörleri | Donanım-öncelikli hızlı prototipleme; harici simülasyon entegrasyonu |
| **Bulut, Veri ve ML** | v1.0–v1.1'de bilinçli olarak bulutsuz; v2.0 (Seed sonrası) planlı | Tam entegre filo yönetimi, bulut veri senkronizasyonu ve ML dağıtımı |
| **Hedef Konum** | İzole/denetlenebilir Ar-Ge, savunma, medikal ve simülasyon-öncelikli robotik ekipleri | Binlerce makinelik bulut bağlantılı ticari robot filoları |

### 5.2 Temel Riskler ve Azaltma Planı

1. **Kapsam Kayması (Yüksek):** v1.0 boyunca fiziksel sürücü, deploy ve bulut özelliklerini kesin dondurmak; tüm PR'ları 4 Studio ekranı kabul kriterine bağlamak.
2. **macOS / Linux Kurulum Sürtünmesi (Yüksek):** Ağır kütüphaneleri `pyproject.toml` extras (`hiyelx[mujoco]`, `hiyelx[kinematics]`) olarak ayırmak ve `macos-runtime-portability` CI işini zorunlu kılmak.
3. **3D Studio Performansı (Orta):** Fizik döngüsünü 50 Hz'de tutup Studio SSE görsel akışını 15–30 Hz'e sınırlamak ve 256 çerçevelik halka tamponunu korumak.
4. **"Sadece Simülasyon" Yatırımcı İtirazı (Yüksek):** v1.0'dan hemen sonra 8 haftalık Faz 5 ile XL430 ve STM32F4/MG995 üzerinde tek satır değişiklikle (`backend: hardware`) gerçek donanım kanıtı sunmak.
5. **Üçüncü Parti Kütüphane Bağımlılığı (Orta):** Kullanıcı kodunda Pinocchio/MuJoCo doğrudan kullanımını engelleyip tüm çağrıları HIYELX adaptörleri arkasında tutmak.
