import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.86.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    console.log("Starting product save operation...");
    const { products } = await req.json();
    console.log(`Received ${products?.length || 0} products to save`);

    if (!products || !Array.isArray(products) || products.length === 0) {
      return new Response(
        JSON.stringify({ error: "لم يتم إرسال منتجات" }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      console.error("Supabase environment variables not configured");
      return new Response(
        JSON.stringify({ error: "خطأ في الإعداد" }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // Prepare products data for insertion
    const productsData = products.map((product: { name: string; description: string }) => ({
      name: product.name,
      description: product.description,
    }));

    console.log("Inserting products into database...");
    const { data, error } = await supabase
      .from("products")
      .insert(productsData)
      .select();

    if (error) {
      console.error("Database insertion error:", error);
      return new Response(
        JSON.stringify({ error: "فشل حفظ المنتجات في قاعدة البيانات" }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    console.log(`Successfully saved ${data.length} products`);

    return new Response(
      JSON.stringify({
        success: true,
        count: data.length,
        message: `تم حفظ ${data.length} منتج بنجاح`,
        products: data,
      }),
      {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (error) {
    console.error("Error in save-products function:", error);
    return new Response(
      JSON.stringify({
        error: error instanceof Error ? error.message : "خطأ غير متوقع",
      }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
