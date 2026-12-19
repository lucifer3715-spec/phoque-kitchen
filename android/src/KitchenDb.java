package cn.ameibao.kitchen;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteDoneException;
import android.database.sqlite.SQLiteOpenHelper;
import android.database.sqlite.SQLiteStatement;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class KitchenDb extends SQLiteOpenHelper {
    KitchenDb(Context context) {
        // Preserve the database if opening it fails. Never silently start over.
        super(context, "kitchen.db", null, 1, db -> {
            throw new IllegalStateException("本机数据库无法读取");
        });
    }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE entries (path TEXT PRIMARY KEY, value TEXT NOT NULL)");
    }

    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        throw new IllegalStateException("不支持的数据库版本");
    }

    String read(String path) {
        // Photos can exceed CursorWindow's row limit. Read a single scalar instead.
        try (SQLiteStatement stmt = getReadableDatabase().compileStatement(
                "SELECT value FROM entries WHERE path=?")) {
            stmt.bindString(1, path);
            return stmt.simpleQueryForString();
        } catch (SQLiteDoneException missing) {
            return null;
        }
    }

    String list(String dir) {
        String prefix = dir + "/";
        JSONArray names = new JSONArray();
        try (Cursor cursor = getReadableDatabase().rawQuery(
                "SELECT path FROM entries WHERE substr(path,1,?)=? ORDER BY path",
                new String[]{String.valueOf(prefix.length()), prefix})) {
            while (cursor.moveToNext()) {
                String name = cursor.getString(0).substring(prefix.length());
                if (!name.contains("/")) names.put(name);
            }
        }
        return names.toString();
    }

    void commit(String json) throws JSONException {
        JSONArray changes = new JSONArray(json);
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try (SQLiteStatement upsert = db.compileStatement("INSERT OR REPLACE INTO entries VALUES(?,?)");
             SQLiteStatement remove = db.compileStatement("DELETE FROM entries WHERE path=?")) {
            for (int i = 0; i < changes.length(); i++) {
                JSONObject item = changes.getJSONObject(i);
                String path = item.getString("path");
                if (item.optBoolean("delete")) {
                    remove.bindString(1, path);
                    remove.executeUpdateDelete();
                } else {
                    upsert.bindString(1, path);
                    upsert.bindString(2, item.getString(item.has("contentUtf8") ? "contentUtf8" : "contentBase64"));
                    upsert.executeInsert();
                    upsert.clearBindings();
                }
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }
}
