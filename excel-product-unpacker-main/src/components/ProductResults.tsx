import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { Product } from "@/pages/Index";

interface ProductResultsProps {
  products: Product[];
}

export const ProductResults = ({ products }: ProductResultsProps) => {
  const handleExport = () => {
    const dataStr = JSON.stringify(products, null, 2);
    const dataBlob = new Blob([dataStr], { type: "application/json" });
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "products.json";
    link.click();
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div className="space-y-1">
          <h2 className="text-3xl font-bold text-foreground">النتائج</h2>
          <p className="text-muted-foreground">
            تم استخراج <Badge variant="secondary" className="mx-1 text-lg font-bold">{products.length}</Badge> منتج
          </p>
        </div>
        
        <Button
          onClick={handleExport}
          variant="outline"
          className="gap-2 hover:bg-primary hover:text-primary-foreground transition-all duration-300"
        >
          <Download className="w-4 h-4" />
          تصدير JSON
        </Button>
      </div>

      {/* Products Grid */}
      <div className="grid gap-6 md:grid-cols-2">
        {products.map((product, index) => (
          <Card
            key={index}
            className="group relative overflow-hidden border-2 hover:border-primary/50 transition-all duration-300 hover:scale-[1.02] bg-gradient-to-br from-card to-card/80"
            style={{ 
              boxShadow: "var(--shadow-soft)",
              animationDelay: `${index * 100}ms`
            }}
          >
            {/* Decorative gradient overlay */}
            <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-primary via-secondary to-accent"></div>
            
            <CardHeader className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <Badge variant="outline" className="text-xs font-semibold shrink-0">
                  منتج #{index + 1}
                </Badge>
              </div>
              
              <CardTitle className="text-xl font-bold text-foreground leading-tight group-hover:text-primary transition-colors duration-300">
                {product.name}
              </CardTitle>
            </CardHeader>
            
            <CardContent>
              <p className="text-muted-foreground leading-relaxed">
                {product.description}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
};
