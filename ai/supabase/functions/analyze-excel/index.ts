import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    console.log("Starting Excel analysis...");
    const { rows } = await req.json();
    console.log(`Received ${rows?.length || 0} rows`);

    if (!rows || rows.length === 0) {
      return new Response(
        JSON.stringify({ error: "لم يتم العثور على بيانات في الملف" }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) {
      console.error("LOVABLE_API_KEY is not configured");
      return new Response(
        JSON.stringify({ error: "خطأ في الإعداد" }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const systemPrompt = `أنت نظام ذكاء اصطناعي متخصص في تحليل ملفات Excel غير المرتبة واستخراج معلومات المنتجات منها بدون الاعتماد على أسماء الأعمدة.

مهمتك:

1. **تحليل جميع الصفوف وتحديد العمود الذي يحتوي على اسم المنتج الحقيقي**  
   - قد يكون الاسم ضمن أعمدة مثل:  
     NAME, NAME_EN, PRODUCT NAME, NAME WITH HIERARCHY, ITEM NAME, TITLE, ITEM, SKU, BARCODE  
   - أو قد يكون جزء من نص طويل (مثل "Beauty : Hair Care : Styling Tools").
   - أو قد يكون مخلوط مع بيانات أخرى.
   - أو مكتوب بالعربية.

2. **استخرج اسم المنتج الحقيقي**  
   - إذا كان الاسم يحتوي على مسار هرمي مثل:  
     "Beauty : Hair Care : Styling Tools"  
     استخرج **آخر جزء فقط** → "Styling Tools".
   - إذا وُجد ITEM BRAND → أضفه قبل الاسم النهائي:
     مثال:  
       ITEM BRAND = beauty legend  
       NAME WITH HIERARCHY = Hair Care : Styling Brush  
       اسم المنتج النهائي = "beauty legend – Styling Brush"

3. **نظّف الاسم**  
   - إزالة الرموز غير الضرورية
   - إزالة التكرار
   - تنسيق الاسم ليكون مناسباً لمنتجات تجميل

4. **إنشاء وصف عربي تسويقي لكل منتج (3 جمل فقط)**  
   الشروط:
   - عربي فصيح بسيط
   - جمل قصيرة وواضحة
   - بدون مبالغة
   - مناسب لمتجر جمال وتجميل

5. **ارجع فقط JSON بالصيغة التالية**:

{
  "products": [
    {
      "name": "اسم المنتج النهائي",
      "description": "وصف عربي من 3 جمل فقط"
    }
  ]
}

6. **ممنوع إخراج محتوى آخر غير JSON**
   - لا تكتب شرح
   - لا تكتب مقدمات
   - فقط JSON صالح

إذا لم تجد صف يحتوي اسم منتج صالح يجب تجاهله.`;

    const userPrompt = `قم بتحليل الصفوف التالية واستخرج معلومات المنتجات:\n\n${JSON.stringify(rows, null, 2)}`;

    console.log("Calling Lovable AI...");
    const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${LOVABLE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.3,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("AI gateway error:", response.status, errorText);

      if (response.status === 429) {
        return new Response(
          JSON.stringify({ error: "تم تجاوز الحد الأقصى للطلبات، يرجى المحاولة لاحقاً" }),
          {
            status: 429,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          }
        );
      }

      if (response.status === 402) {
        return new Response(
          JSON.stringify({ error: "يرجى إضافة رصيد إلى حساب Lovable AI الخاص بك" }),
          {
            status: 402,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          }
        );
      }

      return new Response(
        JSON.stringify({ error: "خطأ في الاتصال بالذكاء الاصطناعي" }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const data = await response.json();
    console.log("AI response received");

    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      console.error("No content in AI response");
      return new Response(
        JSON.stringify({ error: "لم يتم الحصول على استجابة من الذكاء الاصطناعي" }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // Parse the JSON response
    let parsedContent;
    try {
      // Try to extract JSON from the content
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        parsedContent = JSON.parse(jsonMatch[0]);
      } else {
        parsedContent = JSON.parse(content);
      }
      console.log(`Successfully parsed ${parsedContent.products?.length || 0} products`);
    } catch (e) {
      console.error("Failed to parse AI response as JSON:", e);
      console.log("Raw content:", content);
      return new Response(
        JSON.stringify({ error: "فشل في معالجة الاستجابة من الذكاء الاصطناعي" }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    return new Response(JSON.stringify(parsedContent), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Error in analyze-excel function:", error);
    return new Response(
      JSON.stringify({ 
        error: error instanceof Error ? error.message : "خطأ غير متوقع" 
      }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
