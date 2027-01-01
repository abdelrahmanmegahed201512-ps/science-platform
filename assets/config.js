/* =========================================================
   إعدادات الاتصال بـ Supabase
   ---------------------------------------------------------
   سيب القيمتين فاضيين الأول: الموقع هيشتغل في «وضع المعاينة»
   ببيانات تجريبية على جهازك بس، وتقدر تتفرج على الشكل.

   بعد ما تعمل مشروع Supabase (الخطوات في دليل النشر):
   1) افتح Supabase ← Project Settings ← API
   2) انسخ Project URL وحطه في SUPABASE_URL
   3) انسخ المفتاح اللي مكتوب جنبه anon / public وحطه في SUPABASE_ANON_KEY
   4) احفظ الملف ده وارفع الموقع تاني

   ملاحظة مهمة: المفتاح ده «عام» ومش سرّي، ومكتوب في الكود
   عادي — الحماية الحقيقية بتيجي من قواعد الصلاحيات (RLS)
   اللي في ملف supabase/schema.sql.
   عمرك ما تحط هنا المفتاح اللي اسمه service_role.
   ========================================================= */
window.EDU_CONFIG = {
  SUPABASE_URL: "https://htpsgrtazpmpmqzqdazo.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh0cHNncnRhenBtcG1xenFkYXpvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg3OTg1MDAsImV4cCI6MjExNDM3NDUwMH0.HqeQC0s1GPFgc8oO_vzmpQeOLMgOSMs1jG9PwzLBzWk",

  // سيبه true. معناه إن ملفات الدروس محمية وبتتفتح بروابط موقّعة
  // مدتها 15 دقيقة، وده اللي schema.sql بيظبطه (bucket خاص).
  // خليه false بس لو رجعت لنسخة قديمة فيها bucket عام.
  PRIVATE_FILES: true,

  BUCKET: "media"
};
