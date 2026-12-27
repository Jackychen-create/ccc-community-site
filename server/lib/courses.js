// 課程牆（v1.44.0）：設定存在 settings 的 courses，欄位規則在 shared/courses.js
import { supabaseAdmin } from "./env.js";
import { DEFAULT_COURSES } from "../../public/assets/js/shared/courses.js";

export async function getCourses() {
  const { data, error } = await supabaseAdmin.from("settings").select("value").eq("key", "courses").maybeSingle();
  if (error) throw error;
  return data?.value?.items ? data.value : DEFAULT_COURSES;
}
export async function saveCourses(value) {
  const { error } = await supabaseAdmin.from("settings").upsert({ key: "courses", value });
  if (error) throw error;
  return value;
}
