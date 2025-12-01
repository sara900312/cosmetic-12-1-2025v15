import { useCallback } from "react";
import { Upload, FileSpreadsheet, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

interface FileUploaderProps {
  onFileUpload: (file: File) => void;
  isAnalyzing: boolean;
}

export const FileUploader = ({ onFileUpload, isAnalyzing }: FileUploaderProps) => {
  const handleFileChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (file) {
        onFileUpload(file);
      }
    },
    [onFileUpload]
  );

  const handleDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      const file = event.dataTransfer.files?.[0];
      if (file && (file.name.endsWith(".xlsx") || file.name.endsWith(".xls"))) {
        onFileUpload(file);
      }
    },
    [onFileUpload]
  );

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
  };

  return (
    <Card className="relative overflow-hidden border-2 border-dashed border-primary/30 hover:border-primary/60 transition-all duration-300 bg-gradient-to-br from-card to-card/50 backdrop-blur-sm" style={{ boxShadow: "var(--shadow-soft)" }}>
      <div
        className="relative p-12 text-center space-y-6"
        onDrop={handleDrop}
        onDragOver={handleDragOver}
      >
        {/* Animated background gradient */}
        <div className="absolute inset-0 bg-gradient-to-br from-primary/5 via-secondary/5 to-accent/5 animate-pulse"></div>
        
        <div className="relative">
          {isAnalyzing ? (
            <div className="space-y-4">
              <Loader2 className="w-16 h-16 mx-auto text-primary animate-spin" />
              <div className="space-y-2">
                <h3 className="text-xl font-bold text-foreground">جاري التحليل...</h3>
                <p className="text-muted-foreground">الذكاء الاصطناعي يعمل على استخراج المنتجات</p>
              </div>
            </div>
          ) : (
            <>
              <div className="relative inline-block">
                <div className="absolute inset-0 bg-primary/20 blur-2xl rounded-full animate-pulse"></div>
                <FileSpreadsheet className="relative w-16 h-16 mx-auto text-primary" />
              </div>
              
              <div className="space-y-2">
                <h3 className="text-2xl font-bold text-foreground">ارفع ملف Excel</h3>
                <p className="text-muted-foreground max-w-md mx-auto">
                  اسحب وأفلت ملفك هنا أو انقر للاختيار
                </p>
                <p className="text-sm text-muted-foreground/80">
                  يدعم .xlsx و .xls
                </p>
              </div>

              <div className="flex justify-center">
                <Button
                  size="lg"
                  className="relative group bg-gradient-to-r from-primary to-secondary hover:from-primary/90 hover:to-secondary/90 text-white font-bold shadow-lg transition-all duration-300 hover:scale-105"
                  onClick={() => document.getElementById("file-input")?.click()}
                >
                  <Upload className="w-5 h-5 ml-2 transition-transform group-hover:scale-110" />
                  اختر الملف
                </Button>
              </div>

              <input
                id="file-input"
                type="file"
                accept=".xlsx,.xls"
                onChange={handleFileChange}
                className="hidden"
              />
            </>
          )}
        </div>
      </div>
    </Card>
  );
};
