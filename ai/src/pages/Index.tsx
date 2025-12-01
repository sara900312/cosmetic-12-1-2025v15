import { useState, useCallback } from "react";
import * as XLSX from "xlsx";
import { FileUploader } from "@/components/FileUploader";
import { ProductResults } from "@/components/ProductResults";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Sparkles } from "lucide-react";

export interface Product {
  name: string;
  description: string;
}

const Index = () => {
  const [products, setProducts] = useState<Product[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const { toast } = useToast();

  const handleFileUpload = useCallback(async (file: File) => {
    setIsAnalyzing(true);
    setProducts([]);

    try {
      // Read Excel file
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data);
      const sheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[sheetName];
      
      // Convert to JSON (array of objects)
      const jsonData = XLSX.utils.sheet_to_json(worksheet);

      console.log(`Parsed ${jsonData.length} rows from Excel`);

      // Call edge function to analyze
      const { data: result, error } = await supabase.functions.invoke("analyze-excel", {
        body: { rows: jsonData },
      });

      if (error) {
        console.error("Edge function error:", error);
        throw new Error(error.message || "فشل في تحليل الملف");
      }

      if (result?.error) {
        throw new Error(result.error);
      }

      if (result?.products && Array.isArray(result.products)) {
        console.log(`Received ${result.products.length} products`);
        setProducts(result.products);
        
        // Save products to database
        const { data: saveResult, error: saveError } = await supabase.functions.invoke("save-products", {
          body: { products: result.products },
        });

        if (saveError) {
          console.error("Error saving products:", saveError);
          toast({
            title: "تم التحليل بنجاح",
            description: `تم استخراج ${result.products.length} منتج، لكن فشل الحفظ في قاعدة البيانات`,
            variant: "destructive",
          });
        } else {
          console.log("Products saved successfully:", saveResult);
          toast({
            title: "تم التحليل والحفظ بنجاح",
            description: `تم استخراج وحفظ ${result.products.length} منتج في قاعدة البيانات`,
          });
        }
      } else {
        throw new Error("صيغة غير صحيحة للنتائج");
      }
    } catch (error) {
      console.error("Error processing file:", error);
      toast({
        title: "خطأ في التحليل",
        description: error instanceof Error ? error.message : "حدث خطأ غير متوقع",
        variant: "destructive",
      });
    } finally {
      setIsAnalyzing(false);
    }
  }, [toast]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-muted/30 to-background" dir="rtl">
      {/* Hero Section */}
      <div className="relative overflow-hidden">
        <div className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNjAiIGhlaWdodD0iNjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGRlZnM+PHBhdHRlcm4gaWQ9ImdyaWQiIHdpZHRoPSI2MCIgaGVpZ2h0PSI2MCIgcGF0dGVyblVuaXRzPSJ1c2VyU3BhY2VPblVzZSI+PHBhdGggZD0iTSAxMCAwIEwgMCAwIDAgMTAiIGZpbGw9Im5vbmUiIHN0cm9rZT0iaHNsKDIwMCA5NSUgMzUlIC8gMC4xKSIgc3Ryb2tlLXdpZHRoPSIxIi8+PC9wYXR0ZXJuPjwvZGVmcz48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSJ1cmwoI2dyaWQpIi8+PC9zdmc+')] opacity-40"></div>
        
        <div className="container relative mx-auto px-4 pt-16 pb-12">
          <div className="text-center space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-1000">
            <div className="inline-flex items-center gap-2 bg-primary/10 text-primary px-4 py-2 rounded-full text-sm font-semibold">
              <Sparkles className="w-4 h-4" />
              <span>مدعوم بالذكاء الاصطناعي</span>
            </div>
            
            <h1 className="text-5xl md:text-7xl font-black bg-gradient-to-r from-primary via-secondary to-accent bg-clip-text text-transparent leading-tight">
              محلل Excel الذكي
            </h1>
            
            <p className="text-xl md:text-2xl text-muted-foreground max-w-2xl mx-auto font-light">
              استخرج معلومات المنتجات من ملفات Excel غير المرتبة مع أوصاف تسويقية عربية احترافية
            </p>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="container mx-auto px-4 py-12">
        <div className="max-w-4xl mx-auto space-y-12">
          {/* File Uploader */}
          <div className="animate-in fade-in slide-in-from-bottom-8 duration-1000 delay-300">
            <FileUploader onFileUpload={handleFileUpload} isAnalyzing={isAnalyzing} />
          </div>

          {/* Results */}
          {products.length > 0 && (
            <div className="animate-in fade-in slide-in-from-bottom-8 duration-1000">
              <ProductResults products={products} />
            </div>
          )}
        </div>
      </div>

      {/* Footer */}
      <footer className="container mx-auto px-4 py-8 mt-16 border-t border-border/50">
        <p className="text-center text-muted-foreground text-sm">
          مبني بـ ❤️ باستخدام تقنيات الذكاء الاصطناعي المتقدمة
        </p>
      </footer>
    </div>
  );
};

export default Index;
